'use client';
import { useState } from 'react';
import { calendarDays } from '../rules';

export function DateFields({ date, endDate }: { date: string; endDate: string }) {
  const [from, setFrom] = useState(date), [to, setTo] = useState(endDate);
  const days = calendarDays(from, to);
  return <>
    <label>Start date<input type="date" name="startDate" value={from} onChange={e => setFrom(e.target.value)} required/></label>
    <label>End date<input type="date" name="endDate" min={from} value={to} onChange={e => setTo(e.target.value)} required/></label>
    <p role="status">{days ? `${days} calendar ${days === 1 ? 'day' : 'days'} before policy adjustments` : 'Choose valid, ordered dates.'}</p>
  </>;
}
