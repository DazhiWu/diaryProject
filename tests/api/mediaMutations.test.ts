import { describe, expect, it } from 'vitest'

import { cleanDiaryImages } from '@/lib/server/diaryMutation'
import { deleteAudio, parseAudioPath } from '@/lib/server/mediaMutations'

describe('media mutations', () => {
  it('reports failed diary cleanup without skipping later paths', async () => {
    const attempted: string[] = []
    const result = await cleanDiaryImages(['a', 'b'], {
      async remove(bucket, path) {
        expect(bucket).toBe('Diary_Images')
        attempted.push(path)
        if (path === 'a') throw new Error('Storage failure')
      },
    })
    expect(attempted).toEqual(['a', 'b'])
    expect(result).toEqual(['a'])
  })

  it('reports a database-first delete with a residual object', async () => {
    const result = await deleteAudio('audio-1', {
      deleteAudio: async () => 'recording.mp3',
    }, {
      remove: async () => { throw new Error('storage failure') },
    })

    expect(result).toEqual({ databaseDeleted: true, storageDeleted: false, residualPaths: ['recording.mp3'] })
  })

  it('rejects wav and a nested mp3 path', () => {
    expect(() => parseAudioPath('nested/a.mp3')).toThrow()
    expect(() => parseAudioPath('a.wav')).toThrow()
  })
})
