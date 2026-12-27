import ts from 'typescript-eslint';
export default [{ ignores: ['src/generated/**', 'dist/**'] }, ...ts.configs.recommended];
