/** Exports of generated/app.mjs, created by oxide-native build. */
export interface GeneratedApp {
  readonly memory: {readonly buffer: ArrayBufferLike};
  oxide_start(): number;
  oxide_event(id: number, phase: number, x: number, y: number): number;
  oxide_change(id: number, length: number): number;
  oxide_input(length: number): number;
  oxide_output(): number;
  oxide_load(length: number): number;
  oxide_store(): number;
  oxide_state(): number;
  oxide_save(): number;
  oxide_restore(length: number): number;
}

/** Synchronous callbacks for the data selected by the Rust app's persistence function. */
export interface Storage {
  /** Change this identifier when switching storage locations during hot reload. */
  readonly key?: string;
  read(): string | null | undefined;
  write(json: string): void;
  onError(action: 'read' | 'write', error: unknown): void;
}

/** Pass the generated module in Expo Go and null in native release builds. */
export function register(app: GeneratedApp | null, storage?: Storage): void;
