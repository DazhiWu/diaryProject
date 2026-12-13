function escapeCSVCell(value: string): string {
  const singleLine = value.replace(/\r\n|\r|\n/g, '\\n');
  const formulaSafe = /^[\t ]*[=+\-@]/u.test(singleLine) ? `'${singleLine}` : singleLine;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

// 生成CSV格式的日记数据
export function generateCSV(diaryEntries: Array<{date: Date; content: string}>): string {
  // UTF-8 BOM，确保Excel等软件正确识别中文字符
  const BOM = '\uFEFF';

  // CSV标题行
  let csv = BOM + '日期,日记内容\n';

  // 添加每行数据，注意内容中的逗号和引号需要转义
  diaryEntries.forEach(entry => {
    const date = entry.date.toISOString().split('T')[0]; // 格式化为YYYY-MM-DD
    csv += `${escapeCSVCell(date)},${escapeCSVCell(entry.content)}\n`;
  });

  return csv;
}
