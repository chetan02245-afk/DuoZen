import type { Server } from 'socket.io';

let ioInstance: Server | null = null;

export function setSocketServer(io: Server): void {
  ioInstance = io;
}

export function getSocketServer(): Server | null {
  return ioInstance;
}

export function emitToDuo(duoId: string, event: string, payload: unknown): void {
  ioInstance?.to(`duo:${duoId}`).emit(event, payload);
}

export function emitToSession(sessionId: string, event: string, payload: unknown): void {
  ioInstance?.to(`session:${sessionId}`).emit(event, payload);
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  ioInstance?.to(`user:${userId}`).emit(event, payload);
}

export function joinUsersToDuoRoom(userIds: string[], duoId: string): void {
  if (!ioInstance) return;
  for (const uid of userIds) {
    ioInstance.in(`user:${uid}`).socketsJoin(`duo:${duoId}`);
  }
}

export function removeDuoRoom(duoId: string): void {
  if (!ioInstance) return;
  ioInstance.in(`duo:${duoId}`).socketsLeave(`duo:${duoId}`);
}
