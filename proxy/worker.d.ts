export function publicUrl(text: string): URL | null
export function handle(request: Request, env?: { ALLOWED_ORIGINS?: string }, get?: typeof fetch): Promise<Response>
declare const worker: { fetch(request: Request, env: { ALLOWED_ORIGINS?: string }): Promise<Response> }
export default worker
