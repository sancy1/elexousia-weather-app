/**
 * Authentication Helpers
 * Functions for managing authentication state and OAuth flows
 */

import { apiClient } from "./api-client";
import { env } from "./env";
import type { UserProfile, PreferencesUpdate } from "./api-types";

/**
 * Auth API endpoints
 */
export const authApi = {
  /**
   * Initiate Google OAuth login
   * Redirects to Google OAuth consent screen
   */
  loginWithGoogle: () => {
    window.location.href = `${env.API_BASE_URL}/api/auth/google`;
  },

  /**
   * Initiate GitHub OAuth login
   * Redirects to GitHub OAuth consent screen
   */
  loginWithGitHub: () => {
    window.location.href = `${env.API_BASE_URL}/api/auth/github`;
  },

  /**
   * Get current user profile
   * Requires valid session cookie
   */
  getCurrentUser: async (): Promise<UserProfile> => {
    return apiClient.get<UserProfile>("/api/auth/me");
  },

  /**
   * Update user preferences
   */
  updatePreferences: async (preferences: PreferencesUpdate): Promise<UserProfile> => {
    return apiClient.patch<UserProfile>("/api/auth/preferences", preferences);
  },

  /**
   * Logout user
   * Deletes session and clears cookie
   */
  logout: async (): Promise<{ success: boolean; message: string }> => {
    return apiClient.delete<{ success: boolean; message: string }>("/api/auth/logout");
  },

  /**
   * Permanently delete the account and all associated data (GDPR Art. 17).
   * Irreversible — the session cookie is cleared server-side.
   */
  deleteAccount: async (): Promise<{ success: boolean; message: string }> => {
    return apiClient.delete<{ success: boolean; message: string }>("/api/auth/account");
  },
};

/**
 * Get auth callback URL
 */
export const getAuthCallbackUrl = (provider: "google" | "github", success: boolean = true): string => {
  return `/auth/callback?provider=${provider}&success=${success}`;
};
