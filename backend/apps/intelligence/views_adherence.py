"""Authenticated dated adherence API. SQL owns atomic writes and concurrency."""
import logging
from datetime import date
from uuid import UUID

from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.authentication.supabase_auth import SupabaseAuthentication
from .services import recommendation_adherence as service
from .services.lifestyle_repository import get_supabase_client
from .views_lifestyle import _extract_auth_token

logger = logging.getLogger(__name__)


class RecommendationAdherenceView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            return Response(service.daily(str(request.user.id), request.query_params.get("module"),
                                          request.query_params.get("date", date.today().isoformat()),
                                          _extract_auth_token(request)))
        except (ValueError, TypeError):
            return Response({"error": "A valid date and matching explicit pathway are required."}, status=400)
        except Exception:
            logger.exception("Daily adherence retrieval failed")
            return Response({"error": "Activity tracking is unavailable. Retry shortly."}, status=503)

    def post(self, request):
        return self._write(request, False)

    def delete(self, request):
        return self._write(request, True)

    def _write(self, request, delete):
        try:
            data = request.data
            item = str(UUID(data["item_id"]))
            mutation = str(UUID(data["mutation_id"]))
            day = date.fromisoformat(data["scheduled_date"]).isoformat()
            revision = data["expected_revision"]
            if type(revision) is not int or revision < 0:
                raise ValueError()
            client = get_supabase_client(_extract_auth_token(request))
            if client is None:
                raise RuntimeError()
            result = client.rpc("save_recommendation_adherence", {
                "p_item": item, "p_date": day, "p_mutation": mutation,
                "p_revision": revision, "p_status": "delete" if delete else data["status"],
                "p_actual": data.get("actual", {}),
            }).execute()
            return Response({"record": result.data})
        except (ValueError, TypeError, KeyError):
            return Response({"error": "Valid item, date, mutation ID, revision and actual activity are required."}, status=400)
        except Exception as exc:
            code = str(getattr(exc, "code", ""))
            if code in ("40001",):
                return Response({"error": "This entry changed. Reload before editing."}, status=409)
            if code in ("22023", "23514", "22P02", "22003", "22008"):
                return Response({"error": "Check the actual activity values and scheduled date."}, status=400)
            if code in ("42501",):
                return Response({"error": "This recommendation is unavailable for your account."}, status=403)
            logger.exception("Adherence save failed")
            return Response({"error": "Activity was not saved. Retry with the same submission."}, status=503)
