import ExcelJS from 'exceljs';
import { ATTENDANCE_STATUS, WEEKDAYS, weekdayOf } from '@capms/shared';

const FILL = { absent: 'FFFEE2E2', half_day: 'FFFEF3C7', leave: 'FFDBEAFE', holiday: 'FFEDE9FE', week_off: 'FFF1F5F9' };
const hours = (minutes) => Math.round((minutes / 60) * 100) / 100;

/** The register as an Excel file, one row per employee and one column per day. */
export async function registerWorkbook({ month, days, rows }, firmName) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(`Attendance ${month}`, { views: [{ state: 'frozen', xSplit: 2, ySplit: 4 }] });
  sheet.addRow([`${firmName}: attendance ${month}`]).font = { bold: true, size: 14 };
  sheet.addRow([`${Object.values(ATTENDANCE_STATUS).map((s) => `${s.short} = ${s.label}`).join(', ')}, * = late`]);
  sheet.addRow(['', '', '', ...days.map((d) => WEEKDAYS[weekdayOf(d)].slice(0, 2))]);
  const header = sheet.addRow(['Code', 'Name', 'Department', ...days.map((d) => Number(d.slice(8))), 'Present', 'Half days', 'Absent', 'Leave', 'Holidays', 'Week offs', 'Late', 'Hours']);
  header.font = { bold: true };
  for (const { user, cells, totals } of rows) {
    const row = sheet.addRow([
      user.employeeCode || '', user.name, user.department || '',
      ...cells.map((c) => (c.status ? `${ATTENDANCE_STATUS[c.status].short}${c.late ? '*' : ''}` : '')),
      totals.present, totals.half_day, totals.absent, totals.leave, totals.holiday, totals.week_off, totals.late, hours(totals.workedMinutes),
    ]);
    cells.forEach((c, i) => {
      const cell = row.getCell(i + 4);
      cell.alignment = { horizontal: 'center' };
      if (FILL[c.status]) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[c.status] } };
    });
  }
  sheet.columns.forEach((column, i) => {
    column.width = [10, 26, 20][i] || (i < days.length + 3 ? 5 : 11);
  });
  return Buffer.from(await book.xlsx.writeBuffer());
}
