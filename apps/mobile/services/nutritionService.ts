/**
 * BioPulse Mobile — Nutrition Service
 *
 * Dedicated typed service connecting:
 * 1. Supabase public.nutrition_food_logs (STRICT: never legacy food_logs)
 * 2. Django Nutrition Engine (/api/v1/health/nutrition/):
 *    - Nutrition targets
 *    - Meal plans & recommendations
 *    - Meal swaps
 *    - Day regeneration
 */

import { SUPABASE_URL, BACKEND_API_URL, getSupabaseHeaders, getDjangoHeaders, safeRequest, ApiResponse } from './api';
import { invalidateAdherenceProgress } from './adherenceService';

// ============================================================================
// TYPES
// ============================================================================

export interface NutritionTargets {
  dailyCalories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  waterLiters: number;
  recommendedCuisine: 'South Asian' | 'Vegetarian' | 'Low-cost' | string;
}

export interface MealItemEntity {
  id: string;
  name: string;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  portion: string;
  cuisine: string;
  instructions?: string;
  imageUrl?: string;
}

export interface NutritionPlan {
  id: string;
  title: string;
  dietaryPreference: string;
  calorieTarget: number;
  status: 'active' | 'completed' | 'draft';
  days: {
    dayIndex: number;
    dayName: string;
    meals: MealItemEntity[];
  }[];
}

export interface NutritionFoodLog {
  id: string;
  userId: string;
  mealType: string;
  foodName: string;
  portionDescription: string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  loggedAt: string;
  notes?: string;
}

export interface LogFoodInput {
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  foodName: string;
  portionDescription?: string;
  calories: number | null;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  planId?: string;
  planMealId?: string;
  loggedAt?: string;
  notes?: string;
}

export interface SwapMealInput {
  planId: string;
  dayIndex: number;
  mealType: string;
  currentMealId: string;
}

export interface RegenerateDayInput {
  planId: string;
  dayIndex: number;
}

// ============================================================================
// NUTRITION SERVICE CLASS
// ============================================================================

export class NutritionService {
  /**
   * Fetch nutritional targets from Django backend
   */
  static async getNutritionTargets(token: string): Promise<ApiResponse<NutritionTargets>> {
    const url = `${BACKEND_API_URL}/v1/health/nutrition/targets/`;
    const res = await safeRequest<any>(url, {
      method: 'GET',
      headers: getDjangoHeaders(token),
    });

    if (res.data) {
      const d = res.data;
      return {
        data: {
          dailyCalories: Number(d.daily_calories || d.calorie_target) || 1800,
          proteinGrams: Number(d.protein_grams || d.protein_g) || 85,
          carbsGrams: Number(d.carbs_grams || d.carbs_g) || 180,
          fatGrams: Number(d.fat_grams || d.fat_g) || 55,
          waterLiters: Number(d.water_liters) || 2.5,
          recommendedCuisine: d.recommended_cuisine || 'South Asian',
        },
        error: null,
        status: res.status,
      };
    }

    // Default clinical targets if backend has not configured custom plan
    return {
      data: {
        dailyCalories: 1800,
        proteinGrams: 85,
        carbsGrams: 180,
        fatGrams: 55,
        waterLiters: 2.5,
        recommendedCuisine: 'South Asian',
      },
      error: null,
      status: 200,
    };
  }

  /**
   * Fetch active meal plan
   */
  static async getCurrentMealPlan(token: string): Promise<ApiResponse<NutritionPlan | null>> {
    const url = `${BACKEND_API_URL}/v1/health/nutrition/plan/current/`;
    const res = await safeRequest<any>(url, {
      method: 'GET',
      headers: getDjangoHeaders(token),
    });

    if (res.error) return { data: null, error: res.error, status: res.status };
    if (!res.data || !res.data.id) return { data: null, error: null, status: 200 };

    const plan = res.data;
    return {
      data: {
        id: String(plan.id),
        title: plan.title || 'Personalized Endocrine Nutrition Plan',
        dietaryPreference: plan.dietary_preference || 'South Asian',
        calorieTarget: Number(plan.calorie_target) || 1800,
        status: plan.status || 'active',
        days: Array.isArray(plan.days) ? plan.days : [],
      },
      error: null,
      status: 200,
    };
  }

  /**
   * Fetch user nutrition preferences (preferred cuisines, allergies, diet pattern)
   */
  static async getPreferences(token: string): Promise<ApiResponse<any>> {
    const url = `${BACKEND_API_URL}/v1/health/nutrition/preferences/`;
    return safeRequest<any>(url, {
      method: 'GET',
      headers: getDjangoHeaders(token),
    });
  }

  /**
   * Update and persist user nutrition preferences to backend
   */
  static async updatePreferences(token: string, prefs: Record<string, any>): Promise<ApiResponse<any>> {
    const url = `${BACKEND_API_URL}/v1/health/nutrition/preferences/`;
    return safeRequest<any>(url, {
      method: 'PUT',
      headers: getDjangoHeaders(token),
      body: JSON.stringify(prefs),
    });
  }

  /**
   * Check nutrition readiness for personalized meal plan generation
   */
  static async getReadiness(token: string): Promise<ApiResponse<any>> {
    const url = `${BACKEND_API_URL}/v1/health/nutrition/readiness/`;
    return safeRequest<any>(url, {
      method: 'GET',
      headers: getDjangoHeaders(token),
    });
  }

  /**
   * Generate fresh personalized 7-day meal plan
   */
  static async generateWeeklyPlan(token: string): Promise<ApiResponse<NutritionPlan>> {
    const url = `${BACKEND_API_URL}/v1/health/nutrition/plan/weekly/`;
    const res = await safeRequest<any>(url, {
      method: 'POST',
      headers: getDjangoHeaders(token),
      body: JSON.stringify({}),
    });
    if (res.error) return { data: null, error: res.error, status: res.status };
    return { data: res.data, error: null, status: 200 };
  }

  /**
   * Swap a meal in the current plan for an alternative
   */
  static async swapMeal(
    token: string,
    input: SwapMealInput
  ): Promise<ApiResponse<MealItemEntity>> {
    const url = `${BACKEND_API_URL}/v1/health/nutrition/plan/swap-meal/`;
    const res = await safeRequest<any>(url, {
      method: 'POST',
      headers: getDjangoHeaders(token),
      body: JSON.stringify({
        plan_id: input.planId,
        day_index: input.dayIndex,
        meal_type: input.mealType,
        current_meal_id: input.currentMealId,
      }),
    });

    if (res.error) return { data: null, error: res.error, status: res.status };
    return { data: res.data, error: null, status: 200 };
  }

  /**
   * Regenerate meals for an entire day
   */
  static async regenerateDay(
    token: string,
    input: RegenerateDayInput
  ): Promise<ApiResponse<NutritionPlan>> {
    const url = `${BACKEND_API_URL}/v1/health/nutrition/plan/regenerate-day/`;
    const res = await safeRequest<any>(url, {
      method: 'POST',
      headers: getDjangoHeaders(token),
      body: JSON.stringify({
        plan_id: input.planId,
        day_index: input.dayIndex,
      }),
    });

    if (res.error) return { data: null, error: res.error, status: res.status };
    return { data: res.data, error: null, status: 200 };
  }

  // --------------------------------------------------------------------------
  // FOOD LOGS (STRICTLY public.nutrition_food_logs)
  // --------------------------------------------------------------------------

  /**
   * Fetch food logs for a given date from public.nutrition_food_logs
   */
  static async getFoodLogsByDate(
    userId: string,
    token: string,
    dateStr?: string
  ): Promise<ApiResponse<NutritionFoodLog[]>> {
    if (!userId || !token) {
      return { data: null, error: 'User is not authenticated.', status: 401 };
    }

    const targetDate = dateStr || new Date().toISOString().split('T')[0];
    const url = `${SUPABASE_URL}/rest/v1/nutrition_food_logs?user_id=eq.${userId}&logged_at=gte.${targetDate}T00:00:00Z&logged_at=lte.${targetDate}T23:59:59Z&order=logged_at.desc&select=*`;
    const res = await safeRequest<any[]>(url, {
      method: 'GET',
      headers: getSupabaseHeaders(token),
    });

    if (res.error) return { data: null, error: res.error, status: res.status };

    const logs: NutritionFoodLog[] = (res.data || []).map((row: any) => ({
      id: String(row.id),
      userId: String(row.user_id),
      mealType: row.meal_type,
      foodName: row.food_name,
      portionDescription: row.portion_description || '1 serving',
      calories: row.calories == null ? null : Number(row.calories),
      proteinG: row.protein_g == null ? null : Number(row.protein_g),
      carbsG: row.carbs_g == null ? null : Number(row.carbs_g),
      fatG: row.fat_g == null ? null : Number(row.fat_g),
      loggedAt: row.logged_at,
      notes: row.notes || '',
    }));

    return { data: logs, error: null, status: 200 };
  }

  static getFoodLogs = (userId: string, token: string) => NutritionService.getFoodLogsByDate(userId, token);
  static getTodayFoodLogs = (userId: string, token: string) => NutritionService.getFoodLogsByDate(userId, token);

  /**
   * Log food consumption to public.nutrition_food_logs
   */
  static async logFood(
    userId: string,
    token: string,
    input: LogFoodInput
  ): Promise<ApiResponse<NutritionFoodLog>> {
    if (!userId || !token) {
      return { data: null, error: 'User is not authenticated.', status: 401 };
    }

    const payload = {
      user_id: userId,
      meal_type: input.mealType,
      food_name: input.foodName,
      portion_description: input.portionDescription || '1 serving',
      calories: input.calories,
      protein_g: input.proteinG ?? null,
      carbs_g: input.carbsG ?? null,
      fat_g: input.fatG ?? null,
      plan_id: input.planId || null,
      plan_meal_id: input.planMealId || null,
      logged_at: input.loggedAt || new Date().toISOString(),
      notes: input.notes || null,
    };

    const url = `${SUPABASE_URL}/rest/v1/nutrition_food_logs`;
    const res = await safeRequest<any[]>(url, {
      method: 'POST',
      headers: {
        ...getSupabaseHeaders(token),
        Prefer: 'return=representation',
      },
      body: JSON.stringify(payload),
    });

    if (res.error) return { data: null, error: res.error, status: res.status };

    if (!Array.isArray(res.data) || !res.data[0]?.id) return { data: null, error: 'Save confirmation missing. Reload the food diary before retrying.', status: 502 };
    const row = res.data[0];
    return {
      data: {
        id: String(row.id),
        userId,
        mealType: row.meal_type,
        foodName: row.food_name,
        portionDescription: row.portion_description,
        calories: row.calories == null ? null : Number(row.calories),
        proteinG: row.protein_g == null ? null : Number(row.protein_g),
        carbsG: row.carbs_g == null ? null : Number(row.carbs_g),
        fatG: row.fat_g == null ? null : Number(row.fat_g),
        loggedAt: row.logged_at,
        notes: row.notes,
      },
      error: null,
      status: 201,
    };
  }

  /**
   * Delete an existing food log
   */
  static async deleteFoodLog(
    logId: string,
    token: string
  ): Promise<ApiResponse<boolean>> {
    if (!logId || !token) {
      return { data: false, error: 'Log ID and token required.', status: 400 };
    }

    const url = `${SUPABASE_URL}/rest/v1/nutrition_food_logs?id=eq.${logId}`;
    const res = await safeRequest(url, {
      method: 'DELETE',
      headers: getSupabaseHeaders(token),
    });

    if (!res.error) invalidateAdherenceProgress();
    return { data: !res.error, error: res.error, status: res.status };
  }

  static async updateFoodLog(logId: string, token: string, input: LogFoodInput): Promise<ApiResponse<boolean>> {
    if (!logId || !token) return { data: false, error: 'Sign in to edit logs.', status: 401 };
    const res = await safeRequest<unknown[]>(`${SUPABASE_URL}/rest/v1/nutrition_food_logs?id=eq.${encodeURIComponent(logId)}`, {
      method: 'PATCH', headers: { ...getSupabaseHeaders(token), Prefer: 'return=representation' },
      body: JSON.stringify({ food_name: input.foodName, portion_description: input.portionDescription,
        calories: input.calories, protein_g: input.proteinG ?? null, carbs_g: input.carbsG ?? null, fat_g: input.fatG ?? null }),
    });
    if (!res.error) invalidateAdherenceProgress();
    return { data: !res.error && !!res.data?.length, error: res.error, status: res.status };
  }
}

export const nutritionService = NutritionService;

