import ExcelJS from 'exceljs';

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** A table as an Excel file. columns: [{ label, width, value(row), money }]. `total` is a last row of cells. */
export async function tableWorkbook({ title, columns, rows, total }) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Report', { views: [{ state: 'frozen', ySplit: 2 }] });
  sheet.addRow([title]).font = { bold: true, size: 14 };
  sheet.addRow(columns.map((c) => c.label)).font = { bold: true };
  for (const row of rows) sheet.addRow(columns.map((c) => c.value(row) ?? ''));
  if (total) sheet.addRow(total).font = { bold: true };
  columns.forEach((c, i) => {
    const column = sheet.getColumn(i + 1);
    column.width = c.width || 14;
    if (c.money) column.numFmt = '#,##,##0.00';
  });
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function sendXlsx(res, name, buffer) {
  res.set({ 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="${name}.xlsx"` });
  res.send(buffer);
}
