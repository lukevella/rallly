import type { build } from "cn/build";

export declare const cnBuildOptions: (
  cwd: string,
) => NonNullable<Parameters<typeof build>[0]>;
export declare const withCnTables: <T extends object>(
  nextConfig: T,
) => (phase: string, context: unknown) => Promise<T>;
export declare const buildCnTables: () => ReturnType<typeof build>;
