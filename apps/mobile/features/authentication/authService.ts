import { UserProfile, HealthPathway } from './types';
import { mobileSupabaseAuth, SupabaseAuthSession } from '../../lib/supabase';

/**
 * Validates a user's full name.
 * Returns null if valid, or a concise error message.
 */
export function validateFullName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) {
    return 'Full name is required';
  }
  if (trimmed.length < 2) {
    return 'Please enter a valid full name';
  }
  return null;
}

/**
 * Validates an email address.
 * Returns null if valid, or a concise user-friendly error string.
 */
export function validateEmail(email: string): string | null {
  if (!email || typeof email !== 'string') {
    return 'Email address is required';
  }
  const trimmed = email.trim();
  if (!trimmed) {
    return 'Email address is required';
  }
  if (trimmed.length > 254) {
    return 'Email address cannot exceed 254 characters';
  }
  if (/\s/.test(trimmed)) {
    return 'Email address cannot contain spaces';
  }
  if (trimmed.includes('..')) {
    return 'Email address cannot contain consecutive dots';
  }
  const atParts = trimmed.split('@');
  if (atParts.length < 2) {
    return "Email address must include an '@' symbol";
  }
  if (atParts.length > 2) {
    return "Email address cannot contain more than one '@' symbol";
  }
  const [local, domain] = atParts;
  if (!local) {
    return "Please enter a username before the '@' symbol";
  }
  if (local.length > 64) {
    return 'Email username cannot exceed 64 characters';
  }
  if (local.startsWith('.') || local.endsWith('.')) {
    return 'Email username cannot start or end with a dot';
  }
  const localRegex = /^[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
  if (!localRegex.test(local)) {
    return 'Email username contains invalid characters';
  }
  if (!domain || domain.length > 253) {
    return 'Email domain is invalid';
  }
  if (domain.startsWith('.') || domain.endsWith('.')) {
    return 'Email domain cannot start or end with a dot';
  }
  const domainParts = domain.split('.');
  if (domainParts.length < 2) {
    return 'Email domain must include an extension (e.g. .com)';
  }
  for (let i = 0; i < domainParts.length; i++) {
    const label = domainParts[i];
    if (!label || label.length > 63) {
      return 'Email domain segment is invalid';
    }
    if (label.startsWith('-') || label.endsWith('-')) {
      return 'Email domain cannot start or end with a hyphen';
    }
    if (i === domainParts.length - 1) {
      if (!/^[a-zA-Z]{2,63}$/.test(label)) {
        return 'Please enter a valid domain extension (e.g. .com, .org, .ai)';
      }
    } else {
      if (!/^[a-zA-Z0-9-]+$/.test(label)) {
        return 'Email domain contains invalid characters';
      }
    }
  }
  return null;
}

/**
 * Validates login password.
 */
export function validatePassword(password: string): string | null {
  if (!password) {
    return 'Password is required';
  }
  if (password.length < 6) {
    return 'Password must be at least 6 characters';
  }
  return null;
}

/**
 * Validates registration password against security policies.
 * Requirements:
 * - At least 8 characters
 * - Mix of letters and numbers or symbols
 */
export function validateRegistrationPassword(password: string): string | null {
  if (!password) {
    return 'Password is required';
  }
  if (password.length < 8) {
    return 'Password must be at least 8 characters';
  }
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumberOrSymbol = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password);
  if (!hasLetter || !hasNumberOrSymbol) {
    return 'Password must include a mix of letters, numbers or symbols';
  }
  return null;
}

/**
 * Validates password confirmation match.
 */
export function validateConfirmPassword(
  password: string,
  confirmPassword: string
): string | null {
  if (!confirmPassword) {
    return 'Please confirm your password';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match';
  }
  return null;
}

/**
 * Validates terms and conditions agreement.
 */
export function validateTermsAgreement(agreed: boolean): string | null {
  if (!agreed) {
    return 'You must agree to the Terms of Service and Privacy Policy to continue';
  }
  return null;
}

export interface LoginResult {
  success: boolean;
  user?: UserProfile;
  errorMessage?: string;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
  confirmPassword?: string;
  termsAgreed: boolean;
  pathway?: HealthPathway;
}

export interface RegisterResult {
  success: boolean;
  user?: UserProfile;
  errorMessage?: string;
}

// Active in-memory session user
let currentUserProfile: UserProfile | null = null;

function mapSupabaseToUserProfile(
  user: any,
  session?: SupabaseAuthSession | null
): UserProfile {
  const metadata = user.user_metadata || {};
  let pathway: HealthPathway | null = null;
  if (metadata.pathway) {
    pathway = metadata.pathway;
  } else if (metadata.gender === 'female') {
    pathway = 'female_pcos';
  } else if (metadata.gender === 'male') {
    pathway = 'male_hypogonadism';
  }

  const profile: UserProfile = {
    id: user.id || 'usr_' + Date.now(),
    email: user.email || '',
    fullName: metadata.full_name || user.email?.split('@')[0] || 'BioPulse Member',
    gender: metadata.gender,
    pathway,
    isOnboarded: metadata.is_onboarded === true ? true : metadata.is_onboarded === false ? false : undefined,
    createdAt: user.created_at || new Date().toISOString(),
    accessToken: session?.access_token,
  };
  currentUserProfile = profile;
  return profile;
}

/**
 * BioPulse Authentication Service: Login with Email & Password.
 * Connects to Supabase GoTrue Auth service.
 */
export async function loginWithEmailAndPassword(
  email: string,
  password: string
): Promise<LoginResult> {
  const emailError = validateEmail(email);
  if (emailError) {
    return { success: false, errorMessage: emailError };
  }

  const passwordError = validatePassword(password);
  if (passwordError) {
    return { success: false, errorMessage: passwordError };
  }

  const trimmedEmail = email.trim().toLowerCase();

  try {
    const { data, error } = await mobileSupabaseAuth.signInWithPassword({
      email: trimmedEmail,
      password,
    });

    if (error) {
      return { success: false, errorMessage: error.message };
    }

    if (data.user) {
      const user = mapSupabaseToUserProfile(data.user, data.session);
      user.isOnboarded = false;
      return { success: true, user };
    }

    return {
      success: false,
      errorMessage: 'Authentication was rejected. Please verify your credentials.',
    };
  } catch (err: any) {
    return {
      success: false,
      errorMessage: err?.message || 'A network error occurred. Please check your connection.',
    };
  }
}

/**
 * BioPulse Authentication Service: Register Account with Email & Password.
 * Provisions real user in Supabase Auth.
 */
export async function registerWithEmailAndPassword(
  payload: RegisterPayload
): Promise<RegisterResult> {
  const nameError = validateFullName(payload.fullName);
  if (nameError) {
    return { success: false, errorMessage: nameError };
  }

  const emailError = validateEmail(payload.email);
  if (emailError) {
    return { success: false, errorMessage: emailError };
  }

  const passwordError = validateRegistrationPassword(payload.password);
  if (passwordError) {
    return { success: false, errorMessage: passwordError };
  }

  if (payload.confirmPassword !== undefined) {
    const confirmError = validateConfirmPassword(
      payload.password,
      payload.confirmPassword
    );
    if (confirmError) {
      return { success: false, errorMessage: confirmError };
    }
  }

  const termsError = validateTermsAgreement(payload.termsAgreed);
  if (termsError) {
    return { success: false, errorMessage: termsError };
  }

  const trimmedEmail = payload.email.trim().toLowerCase();

  try {
    const { data, error } = await mobileSupabaseAuth.signUp({
      email: trimmedEmail,
      password: payload.password,
      data: {
        full_name: payload.fullName.trim(),
        pathway: payload.pathway || undefined,
        terms_agreed: true,
        terms_agreed_at: new Date().toISOString(),
      },
    });

    if (error) {
      return { success: false, errorMessage: error.message };
    }

    if (data.user) {
      const user = mapSupabaseToUserProfile(data.user, data.session);
      user.isOnboarded = false;
      return { success: true, user };
    }

    return {
      success: false,
      errorMessage: 'Could not create account at this time. Please try again.',
    };
  } catch (err: any) {
    return {
      success: false,
      errorMessage: err?.message || 'An error occurred during account creation.',
    };
  }
}

/**
 * Send password reset recovery email via Supabase
 */
export async function sendPasswordResetEmail(
  email: string
): Promise<{ success: boolean; message: string }> {
  const emailError = validateEmail(email);
  if (emailError) {
    return { success: false, message: emailError };
  }
  return mobileSupabaseAuth.resetPasswordForEmail(email);
}

/**
 * Update user password with recovery token or active session
 */
export async function resetUserPassword(
  newPassword: string,
  token?: string
): Promise<{ success: boolean; message: string }> {
  return mobileSupabaseAuth.updateUserPassword(newPassword, token);
}

/**
 * Initiate Google OAuth authentication flow
 */
export async function signInWithGoogle(
  redirectTo?: string
): Promise<{ success: boolean; error?: string }> {
  return mobileSupabaseAuth.signInWithGoogle(redirectTo);
}

/**
 * Log out and invalidate active session
 */
export async function logoutUser(): Promise<void> {
  currentUserProfile = null;
  await mobileSupabaseAuth.signOut();
}

/**
 * Retrieve the current in-memory user profile
 */
export function getCurrentUser(): UserProfile | null {
  const session = mobileSupabaseAuth.getSession();
  if (!session?.user) { currentUserProfile = null; return null; }
  if (currentUserProfile?.id === session.user.id) {
    currentUserProfile = { ...currentUserProfile, accessToken: session.access_token };
    return currentUserProfile;
  }
  return mapSupabaseToUserProfile(session.user, session);
}

/**
 * Update the user's selected pathway in active session
 */
export function updateUserPathway(pathway: HealthPathway): UserProfile | null {
  if (currentUserProfile) {
    currentUserProfile = {
      ...currentUserProfile,
      pathway,
    };
    return currentUserProfile;
  }
  return null;
}
