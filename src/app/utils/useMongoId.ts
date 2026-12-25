import { ObjectId } from "mongodb";
import AppError from "./AppError";

const OBJECT_ID_HEX = /^[0-9a-fA-F]{24}$/;

const useMongoId = (value: unknown): ObjectId => {
  if (typeof value !== "string" || !OBJECT_ID_HEX.test(value)) {
    throw new AppError(400, "Invalid id");
  }
  return new ObjectId(value);
};

export default useMongoId;
