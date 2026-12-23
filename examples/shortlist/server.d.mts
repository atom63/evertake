export declare const TEST_USER: { email: string; password: string }
export declare function start(options?: { port?: number }): Promise<{ url: string; close: () => Promise<void> }>
