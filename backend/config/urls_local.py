"""Development-only target disclosure, without keys or patient data."""
from django.conf import settings
from django.http import JsonResponse, HttpResponseForbidden
from django.urls import path
from .urls import urlpatterns as application_urls

def local_environment(request):
    if request.META.get("REMOTE_ADDR") not in ("127.0.0.1", "::1"):
        return HttpResponseForbidden()
    return JsonResponse({
        "local_only": True,
        "supabase_url": settings.SUPABASE_URL,
        "sqlite_fallback": settings.ALLOW_LOCAL_SQLITE_FALLBACK,
        "llm_provider": settings.LLM_PROVIDER,
        "django_database": "scratch/local-django.sqlite3",
    })

urlpatterns = [path("__local__/environment/", local_environment)] + application_urls
