'use client';
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import type { AttendanceFormState } from './actions';

export function AttendanceForm({ action, children, label, confirmation, deactivate, once, resetOnSuccess }:
  { action: (state: AttendanceFormState, input: FormData) => Promise<AttendanceFormState>;
    children?: ReactNode; label: string; confirmation?: string; deactivate?: boolean; once?: boolean; resetOnSuccess?: boolean }) {
  const locked = useRef(false);
  const element = useRef<HTMLFormElement>(null);
  const [state, dispatch, pending] = useActionState(async (previous: AttendanceFormState, input: FormData) => {
    try { return await action(previous, input); }
    finally { locked.current = false; }
  }, { message: '' });
  useEffect(() => {
    if (resetOnSuccess && state.success) element.current?.reset();
  }, [resetOnSuccess, state]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current || pending || (once && state.success)) return;
    const form = new FormData(event.currentTarget);
    const prompt = confirmation ?? (deactivate && form.get('active') === 'false'
      ? 'Deactivate this shift? Existing assignments keep their saved schedules.' : undefined);
    if (prompt && !window.confirm(prompt)) return;
    locked.current = true;
    startTransition(() => dispatch(form));
  }
  return <form ref={element} method="post" onSubmit={submit} className="record-form">
    <fieldset disabled={pending || (once && state.success)}>
      {children}<button type="submit">{pending ? 'Saving…' : label}</button>
    </fieldset>
    {state.message && <p role={state.success ? 'status' : 'alert'}>{state.message}</p>}
  </form>;
}
