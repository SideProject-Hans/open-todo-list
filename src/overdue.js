import { format, isValid, parse, startOfDay } from 'date-fns';

const DATE_FORMAT = 'yyyy-MM-dd';

export function isOverdue(dueDate, now = new Date()) {
  if (typeof dueDate !== 'string') {
    throw new RangeError('dueDate must be a YYYY-MM-DD string');
  }

  const due = parse(dueDate, DATE_FORMAT, new Date());
  // parse 也接受未補零的日期，轉回字串比對才能確保格式完全相符。
  if (!isValid(due) || format(due, DATE_FORMAT) !== dueDate) {
    throw new RangeError(`Invalid dueDate: ${dueDate}`);
  }
  if (!isValid(now)) {
    throw new RangeError('now must be a valid Date');
  }

  return startOfDay(now) > due;
}
