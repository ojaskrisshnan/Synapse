/**
 * Authentication API module for Synapse.
 * Supports teacher & student registration, login, profile check, and account deletion.
 */

import { apiFetch } from "./client";

export type Role = "teacher" | "student";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface AuthResponse {
  accessToken: string;
  tokenType: string;
  user: User;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  rememberMe?: boolean;
}

export interface LoginPayload {
  email?: string;
  username?: string;
  password: string;
  rememberMe?: boolean;
}

export async function registerTeacher(payload: RegisterPayload): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/auth/register/teacher", {
    method: "POST",
    body: JSON.stringify(payload),
    requiresAuth: false,
  });
}

export async function registerStudent(payload: RegisterPayload): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/auth/register/student", {
    method: "POST",
    body: JSON.stringify(payload),
    requiresAuth: false,
  });
}

export async function login(payload: LoginPayload): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
    requiresAuth: false,
  });
}

export async function getMe(): Promise<User> {
  return apiFetch<User>("/auth/me", {
    method: "GET",
    requiresAuth: true,
  });
}

export async function deleteAccount(): Promise<{ status: string; message: string }> {
  return apiFetch<{ status: string; message: string }>("/auth/me", {
    method: "DELETE",
    requiresAuth: true,
  });
}
