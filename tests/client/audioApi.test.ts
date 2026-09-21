import { afterEach, describe, expect, it, vi } from 'vitest'

import { updateAudioMessage } from '@/lib/audioApi'

afterEach(() => vi.restoreAllMocks())

describe('audio API client', () => {
  it('updates audio metadata through the authorized PATCH endpoint', async () => {
    const updated = {
      id: 'audio-1',
      title: '新标题',
      author: '致致',
      date: '2026-09-20',
      audioUrl: '/api/media/audio?path=recording.mp3',
      audioPath: 'recording.mp3',
      duration: 60,
      createdAt: '2026-09-20T00:00:00.000Z',
    }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(updated), { status: 200 }))

    await expect(updateAudioMessage('audio-1', {
      title: '新标题',
      author: '致致',
      date: '2026-09-20',
    })).resolves.toEqual(updated)

    expect(fetchMock).toHaveBeenCalledWith('/api/audio/audio-1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '新标题', author: '致致', date: '2026-09-20' }),
    })
  })
})
