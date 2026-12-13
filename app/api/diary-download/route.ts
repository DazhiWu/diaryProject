import { NextResponse } from 'next/server';
import { assertAllowedOrigin } from '@/lib/server/origin';
import { HttpError, readSession, requireAdmin } from '@/lib/server/session';
import { readDiaryPages } from '@/lib/server/diaryPages';
import { dateRangeFields, readJsonBody, REQUEST_LIMITS } from '@/lib/server/requestLimits';
import { generateCSV } from '@/lib/server/diaryCsv';

export async function POST(request: Request) {
  try {
    await assertAllowedOrigin(request);
    requireAdmin(await readSession(request.headers.get('cookie')));
    const body = await readJsonBody(request, REQUEST_LIMITS.csvJson) as { startDate?: unknown; endDate?: unknown } | null;
    const range = dateRangeFields(body?.startDate, body?.endDate);
    const startDate = range.start;
    const endDate = range.end;

    // 获取指定日期范围内的日记
    const diaryEntries = await readDiaryPages('export', range)

    // 只保留需要的字段：日期和内容
    const filteredEntries = (diaryEntries ?? []).map(entry => ({
      date: new Date(entry.date),
      content: entry.content ?? ''
    }));

    // 生成CSV
    const csvContent = generateCSV(filteredEntries);
    
    // 设置响应头，告诉浏览器这是一个CSV文件
    return new Response(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="diary_export_${startDate}_to_${endDate}.csv"`,
        'Content-Length': new TextEncoder().encode(csvContent).byteLength.toString()
      }
    });
  } catch (error: unknown) {
    if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('API路由中的错误:', error);
    
    // 返回具体的错误信息
    return NextResponse.json({ error: 'Diary export failed' }, { status: 500 });
  }
}
