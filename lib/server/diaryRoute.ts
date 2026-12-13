import 'server-only'
import { NextResponse } from 'next/server'
import { HttpError } from './session'

export type DiaryContext = { params: Promise<{ id: string }> }

export function diaryId({ id }: { id: string }) {
  const number = Number(id)
  if (!Number.isSafeInteger(number) || number < 1) throw new HttpError(400, 'Invalid diary id')
  return number
}

export function diaryError(error: unknown) {
  if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status })
  return NextResponse.json({ error: 'Diary request failed' }, { status: 500 })
}
