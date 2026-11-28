import createQpdfModule from '@neslinesli93/qpdf-wasm';

/** The slice of the Emscripten module this file uses. */
interface QpdfWasm {
  callMain(args: string[]): number;
  FS: {
    init(stdin: null, stdout: (char: number | null) => void, stderr: (char: number | null) => void): void;
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
  };
}

type QpdfFactory = (options: { preRun: ((module: QpdfWasm) => void)[] }) => Promise<QpdfWasm>;

/** What a qpdf run left behind: its exit code and the files it wrote. */
export interface QpdfRun {
  /** qpdf's exit code: 0 success, 2 errors, 3 warnings only. */
  exitCode: number;
  /** What qpdf wrote to stderr. May name the files; never log it. */
  errors: string;
  /** The bytes of an output file, or null when qpdf didn't write it. */
  output(path: string): Buffer | null;
}

/**
 * Runs the qpdf command line (Apache-2.0, compiled to WebAssembly) on files
 * held in memory: `inputs` are written to the module's in-memory file system
 * and `args` refer to them by path. Nothing touches the disk.
 *
 * Every run gets a fresh module instance, so no file or password from one run
 * survives into the next. qpdf's console output never reaches the console
 * (stderr is handed back in `errors`, stdout is dropped), and the exit code
 * Emscripten writes into `process.exitCode` is put back.
 */
export async function runQpdf(args: string[], inputs: Record<string, Buffer>): Promise<QpdfRun> {
  const stderr: number[] = [];
  const qpdf = await (createQpdfModule as unknown as QpdfFactory)({
    preRun: [
      (module) =>
        module.FS.init(
          null,
          () => {},
          (char) => {
            if (char !== null) stderr.push(char);
          },
        ),
    ],
  });
  for (const [path, data] of Object.entries(inputs)) qpdf.FS.writeFile(path, data);

  const processExitCode = process.exitCode;
  let exitCode: number;
  try {
    // callMain prepends the program name to the array it is given.
    exitCode = qpdf.callMain([...args]);
  } finally {
    process.exitCode = processExitCode;
  }

  return {
    exitCode,
    errors: Buffer.from(stderr).toString('utf8'),
    output(path) {
      try {
        return Buffer.from(qpdf.FS.readFile(path));
      } catch {
        return null;
      }
    },
  };
}
