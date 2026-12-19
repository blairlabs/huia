import { Result } from "effect";

type Load = Promise<Result.Result<unknown, unknown>>;

type Successes<T extends readonly Load[]> = {
  -readonly [K in keyof T]: Result.Result.Success<Awaited<T[K]>>;
};

type Failure<T extends readonly Load[]> = Result.Result.Failure<Awaited<T[number]>>;

/**
 * Runs `Result` loads concurrently and settles on the first typed failure without waiting for the rest.
 * @returns The successes in input order, or the first typed failure to settle.
 * @throws Rejects with the first rejection from `loads`, which is a defect.
 */
export async function allResultsFailFast<const T extends readonly Load[]>(
  loads: T,
): Promise<Result.Result<Successes<T>, Failure<T>>> {
  const settled = await new Promise<Result.Result<unknown[], unknown>>((resolve, reject) => {
    Promise.all(
      loads.map(async (load) => {
        const result = await load;

        if (Result.isFailure(result)) resolve(Result.fail(result.failure));

        return result;
      }),
    ).then((results) => resolve(Result.all(results)), reject);
  });

  // SAFETY: successes keep the order of `loads`, and the failure comes from one of `loads`.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- `loads.map` erases the tuple and failure types.
  return settled as Result.Result<Successes<T>, Failure<T>>;
}
