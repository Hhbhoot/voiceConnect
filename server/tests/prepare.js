// Runs before the tests ("pretest"). The test files run in parallel and would
// otherwise all download MongoDB at the same time and break each other.
import { MongoBinary } from "mongodb-memory-server-core";

await MongoBinary.getPath();
