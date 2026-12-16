// Enforce the byte limit even for chunked uploads before decoding or parsing.
export async function boundedBody(request: Request, limit: number): Promise<Response | null> {
  if (!Number.isFinite(limit) || limit <= 0 || Number(request.headers.get('content-length')) > limit) return null
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (reader) {
    const {done,value} = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      void reader.cancel().catch(()=>{})
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.length }
  return new Response(bytes,{headers:{'Content-Type':request.headers.get('Content-Type') ?? ''}})
}
