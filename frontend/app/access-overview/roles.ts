const names = {
  'Branch Manager': 'Branch team',
  'Department Manager': 'Department team',
  'Director/CEO': 'Company headcount',
  Auditor: 'Audit activity',
};

export function overviewTitle(role: string) {
  return Object.hasOwn(names, role) ? names[role as keyof typeof names] : null;
}
