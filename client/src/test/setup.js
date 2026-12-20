import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';

// The default of 1 second is too short when the test files run in parallel on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

afterEach(() => cleanup());
