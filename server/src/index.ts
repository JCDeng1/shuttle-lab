import { BadmintonRoom, type Env } from './room';
import { generateRoomCode, isValidRoomCode, normalizeRoomCode } from './protocol';

export { BadmintonRoom };

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, service: 'shuttle-lab-relay' });
    }

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      const roomCode = generateRoomCode();
      return jsonResponse({
        roomCode,
        wsPath: `/ws/${roomCode}`,
      });
    }

    if (url.pathname.startsWith('/ws/')) {
      const rawCode = url.pathname.slice(4);
      const code = normalizeRoomCode(rawCode);
      if (!isValidRoomCode(code)) {
        return jsonResponse({ error: 'INVALID_ROOM_CODE', message: '房間碼必須為 5 碼有效字元' }, 400);
      }
      const id = env.ROOMS.idFromName(code);
      const stub = env.ROOMS.get(id);
      return stub.fetch(request);
    }

    return jsonResponse({ error: 'NOT_FOUND', path: url.pathname }, 404);
  },
};
