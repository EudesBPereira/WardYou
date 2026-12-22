import { io, type Socket } from "socket.io-client";

let socket: Socket | null = null;

export type RealtimeHandlers = Record<string, (payload: unknown) => void>;

/**
 * Connect to the backend Socket.IO server. The access token is sent in the
 * handshake; the server joins the user to their personal + family rooms and
 * pushes events (parental, zones, sos). Reconnects automatically.
 *
 * TOKEN SEMPRE FRESCO: `auth` e uma funcao, chamada a cada (re)conexao. Com
 * `auth: { token }` a reconexao apos uma queda de rede reenviava o token da
 * criacao do socket -- vencido depois de 15 min -- e falhava em todas as
 * tentativas ate algo mais renovar a sessao.
 *
 * `onAuthExpired`: o servidor derruba o socket quando o token vence
 * ("io server disconnect", que o cliente NAO reconecta sozinho) e recusa
 * handshake com token vencido ("unauthorized"). Nos dois casos quem chama
 * renova a sessao; o token novo reabre o socket.
 */
export function connectRealtime(
  baseUrl: string,
  getToken: () => string | undefined,
  handlers: RealtimeHandlers,
  onAuthExpired: () => void,
  onReconnect?: () => void,
): Socket {
  disconnectRealtime();
  socket = io(baseUrl, {
    path: "/realtime",
    auth: (cb) => cb({ token: getToken() }),
    transports: ["websocket"],
    reconnection: true,
    reconnectionAttempts: 10,
  });
  for (const [event, fn] of Object.entries(handlers)) socket.on(event, fn);
  // Eventos emitidos enquanto o socket estava caido se perderam; quem chama
  // refaz o que importa. A primeira conexao nao conta: as telas acabaram de buscar.
  let connectedOnce = false;
  socket.on("connect", () => {
    if (connectedOnce) onReconnect?.();
    connectedOnce = true;
  });
  socket.on("disconnect", (reason) => {
    if (reason === "io server disconnect") onAuthExpired();
  });
  socket.on("connect_error", (err) => {
    if (err?.message === "unauthorized") onAuthExpired();
  });
  return socket;
}

export function disconnectRealtime() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

export function isRealtimeConnected(): boolean {
  return socket?.connected ?? false;
}
