import type { Server as HttpServer } from "node:http";
import { Server as IOServer } from "socket.io";
import { prisma } from "./db.js";

const STATUS_ACTIVE = 1;

let io: IOServer | null = null;

export interface VerifiedToken {
  sub: string;
  /** Prazo do access token (segundos epoch). Obrigatorio no verify (requiredClaims). */
  exp?: number;
}

/**
 * Attach a Socket.IO server to the HTTP server. Clients authenticate by passing
 * their access token in `handshake.auth.token`; on connect they auto-join their
 * personal room (`user:{id}`) and every active family room (`family:{id}`), so
 * the backend can target them without the client managing rooms.
 */
export function initRealtime(
  httpServer: HttpServer,
  verify: (token: string) => VerifiedToken | null,
  corsOrigins: string[],
) {
  io = new IOServer(httpServer, {
    cors: { origin: corsOrigins, credentials: true },
    path: "/realtime",
  });

  io.use((socket, next) => {
    const token = (socket.handshake.auth?.token as string | undefined) ?? undefined;
    const payload = token ? verify(token) : null;
    if (!payload) return next(new Error("unauthorized"));
    socket.data.userId = payload.sub;
    socket.data.exp = payload.exp;
    next();
  });

  io.on("connection", async (socket) => {
    const userId = socket.data.userId as string;
    // O token so e conferido no handshake. Sem este prazo, um socket aberto
    // continuava recebendo eventos da familia depois de o token vencer (M-3).
    // O cliente trata a queda ("io server disconnect") renovando a sessao e
    // reconectando com o token novo (apps/mobile realtimeService.ts).
    const exp = socket.data.exp as number | undefined;
    if (exp) {
      const ms = exp * 1000 - Date.now();
      if (ms <= 0) {
        socket.disconnect(true);
        return;
      }
      // setTimeout estoura acima de ~24,8 dias; o access token dura minutos.
      const timer = setTimeout(() => socket.disconnect(true), Math.min(ms, 2 ** 31 - 1));
      socket.on("disconnect", () => clearTimeout(timer));
    }
    socket.join(`user:${userId}`);
    try {
      const memberships = await prisma.family_members.findMany({
        // So membros ATIVOS entram na sala: quem esta pendente de aprovacao (ou foi
        // removido) nao pode escutar eventos da familia.
        where: { UserId: userId, Status: STATUS_ACTIVE },
        select: { FamilyId: true },
      });
      for (const m of memberships) socket.join(`family:${m.FamilyId}`);
    } catch {
      /* room join is best-effort */
    }
  });
}

/** Coloca os sockets ja conectados do usuario na sala da familia (aprovacao). */
export function joinUserToFamilyRoom(userId: string, familyId: string) {
  io?.in(`user:${userId}`).socketsJoin(`family:${familyId}`);
}

/** Tira os sockets ja conectados do usuario da sala da familia (remocao). */
export function removeUserFromFamilyRoom(userId: string, familyId: string) {
  io?.in(`user:${userId}`).socketsLeave(`family:${familyId}`);
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(`user:${userId}`).emit(event, payload);
}

export function emitToUsers(userIds: string[], event: string, payload: unknown) {
  for (const id of new Set(userIds)) emitToUser(id, event, payload);
}

export function emitToFamily(familyId: string, event: string, payload: unknown) {
  io?.to(`family:${familyId}`).emit(event, payload);
}

/** Derruba todos os sockets do usuario (conta excluida). */
export function disconnectUser(userId: string) {
  io?.in(`user:${userId}`).disconnectSockets(true);
}
