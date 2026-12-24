import '@testing-library/jest-dom/vitest';

// Браузърът в тестовете е италиански — както повечето офиси на клиентите.
Object.defineProperty(window.navigator, 'language', { value: 'it-IT', configurable: true });
