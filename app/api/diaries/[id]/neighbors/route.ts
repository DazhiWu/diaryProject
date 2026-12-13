import { NextResponse } from 'next/server'
import { getDiaryNeighbors } from '@/lib/server/diaryAccess'
import { diaryError, diaryId, type DiaryContext } from '@/lib/server/diaryRoute'
import { readSession } from '@/lib/server/session'

export async function GET(request: Request, { params }: DiaryContext) {
  try {
    const session = await readSession(request.headers.get('cookie'))
    return NextResponse.json(await getDiaryNeighbors(diaryId(await params), session?.role ?? 'guest'))
  } catch (error) {
    return diaryError(error)
  }
}
