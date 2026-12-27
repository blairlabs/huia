import { expect, test } from "vite-plus/test";
import { describeWorkerError } from "@/lib/worker-error";

test("describeWorkerError keeps an error's name and message and does not echo other thrown values", () => {
  expect(describeWorkerError(new RangeError("bad size"))).toEqual({
    name: "RangeError",
    message: "bad size",
  });
  expect(describeWorkerError({ secret: "payload" })).toEqual({
    name: "UnknownError",
    message: "A non-error value was thrown",
  });
});
