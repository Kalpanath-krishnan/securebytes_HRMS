'use client';

export function DocumentFile() {
  return <label>File<input type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
    onChange={event => {
      const input = event.currentTarget;
      const size = input.files?.[0]?.size ?? 0;
      input.setCustomValidity(size > 512 * 1024 ? 'Choose a file of 512 KiB or less.' : '');
    }}/></label>;
}
