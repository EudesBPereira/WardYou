import * as AppBlock from "@modules/app-block";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import i18next from "i18next";
import { apiClient, ApiError } from "./client";
import { env, useMocks } from "@/lib/env";
import { useSession } from "@/stores/session";
import { useAppLock } from "@/stores/appLock";
import { storage } from "@/lib/storage";
import { useConsentGates } from "@/stores/consentGates";
import type {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  RegisterDeviceRequest,
} from "./types";

/** Build a fake session for the web/offline preview when no API is configured. */
function mockAuth(email: string, fullName?: string): AuthResponse {
  const now = Date.now();
  const name = fullName ?? email.split("@")[0].replace(/^\w/, (c) => c.toUpperCase());
  return {
    userId: "mock-user",
    fullName: name,
    email,
    accessToken: "mock-access-token",
    refreshToken: "mock-refresh-token",
    accessTokenExpiresAt: new Date(now + 15 * 60_000).toISOString(),
    refreshTokenExpiresAt: new Date(now + 30 * 24 * 60 * 60_000).toISOString(),
    avatarUrl: null,
  };
}

/**
 * Sessao nova a partir de uma autenticacao REAL (senha, cadastro, Google).
 * A pessoa acabou de provar quem e: o bloqueio do app (que nasce trancado para
 * o arranque a frio) e destrancado aqui. Antes, logo depois de digitar a senha
 * -- ou de criar a conta --, o app pedia a digital (visto no Redmi, 2026-12-11).
 * A renovacao de token NAO passa por aqui (usa updateTokens), entao isto nao
 * destranca nada sozinho.
 */
async function openSession(auth: AuthResponse): Promise<void> {
  useAppLock.getState().unlock();
  await useSession.getState().setSession(auth);
}

function clearAntifurtoRemoteSafe() {
  try {
    AppBlock.clearAntifurtoRemote();
  } catch {
    // APK sem a funcao: nada a limpar
  }
}

export const authApi = {
  async login(req: LoginRequest): Promise<AuthResponse> {
    const auth = useMocks
      ? mockAuth(req.email)
      : await apiClient.post<AuthResponse>("/api/v1/auth/login", req, false);
    await openSession(auth);
    return auth;
  },

  async register(req: RegisterRequest): Promise<AuthResponse> {
    const auth = useMocks
      ? mockAuth(req.email, req.fullName)
      : await apiClient.post<AuthResponse>("/api/v1/auth/register", req, false);
    // Guarda se declarou ser menor: o onboarding nao oferece "Sou responsavel" a menor de 18.
    if (auth.isMinor !== undefined) {
      await useConsentGates.getState().patch(auth.userId, { minor: auth.isMinor });
    }
    await openSession(auth);
    return auth;
  },

  /**
   * Google Sign-In (server-side auth-code flow). Opens the API's /external/google/start
   * in an auth session; the API bounces through Google and redirects back to
   * `wardyou://auth/callback?code=…`, which we exchange for real tokens. First sign-in
   * auto-creates the account server-side.
   */
  async googleSignIn(): Promise<AuthResponse> {
    if (useMocks) {
      const auth = mockAuth("usuario.google@wardyou.com", "Usuário Google");
      await openSession(auth);
      return auth;
    }

    const redirectUrl = "wardyou://auth/callback";
    const startUrl = `${env.apiBaseUrl.replace(/\/+$/, "")}/api/v1/auth/external/google/start`;
    const result = await WebBrowser.openAuthSessionAsync(startUrl, redirectUrl);

    if (result.type === "cancel" || result.type === "dismiss") {
      throw new ApiError(0, "cancelled");
    }
    if (result.type !== "success" || !result.url) {
      throw new ApiError(0, "google", "GOOGLE_FAILED");
    }

    const { queryParams } = Linking.parse(result.url);
    const code = queryParams?.code as string | undefined;
    const error = queryParams?.error as string | undefined;
    if (error || !code) {
      throw new ApiError(0, "google", "GOOGLE_FAILED");
    }

    const auth = await apiClient.post<AuthResponse>("/api/v1/auth/external/exchange", { code }, false);
    await openSession(auth);
    return auth;
  },

  /** Termos + ano de nascimento de conta criada sem o formulario (Google).
   *  Guarda se e menor, como o cadastro faz: o onboarding nao oferece
   *  "Sou responsavel" a menor de 18. */
  async acceptTermsLate(req: { acceptedTermsVersion: string; birthYear: number }): Promise<void> {
    if (useMocks) return;
    const r = await apiClient.post<{ isMinor: boolean }>("/api/v1/consents/registration", req);
    const userId = useSession.getState().session?.userId;
    if (userId) await useConsentGates.getState().patch(userId, { minor: r.isMinor });
  },

  /** Request a password-reset email. Always resolves (the API never reveals
   *  whether the address exists); the reset itself happens on the web page the
   *  emailed link opens. */
  async forgotPassword(email: string): Promise<void> {
    if (useMocks) return;
    await apiClient.post("/api/v1/auth/forgot-password", { email, language: i18next.language }, false);
  },

  async logout(): Promise<void> {
    const session = useSession.getState().session;
    const refreshToken = session?.refreshToken;
    try {
      if (!useMocks && refreshToken) {
        // deviceId: o servidor limpa o PushToken deste aparelho. Sem ele, quem
        // entrasse com outra conta no mesmo telefone continuava recebendo os
        // pushes da conta anterior -- inclusive SOS. Mesma chave que
        // usePushRegistration grava ao registrar o token.
        const deviceId = session?.userId
          ? await storage.getItem(`wardyou_push_device_${session.userId}`).catch(() => null)
          : null;
        await apiClient.post("/api/v1/auth/logout", deviceId ? { refreshToken, deviceId } : { refreshToken });
      }
    } finally {
      // O token do SOS nativo do antifurto e desta conta: nao pode sobreviver
      // ao logout (nem disparar SOS em nome de quem saiu).
      clearAntifurtoRemoteSafe();
      await useSession.getState().clear();
    }
  },

  registerDevice(req: RegisterDeviceRequest) {
    return apiClient.post<{ deviceId: string }>("/api/v1/auth/register-device", req);
  },
};
