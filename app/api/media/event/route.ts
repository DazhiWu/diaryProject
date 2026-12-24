import { createSupabaseMediaStore, eventMedia } from '@/lib/server/media'

export async function GET(request: Request) {
  return eventMedia(request, await createSupabaseMediaStore())
}
