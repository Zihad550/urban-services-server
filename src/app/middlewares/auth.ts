import { Collection } from "mongodb";
import { getAuth } from "firebase-admin/auth";
import catchAsync from "../utils/catchAsync";
import AppError from "../utils/AppError";

let usersCollection: Collection | null = null;

export const initAuth = (collection: Collection) => {
  usersCollection = collection;
};

const auth = (...roles: string[]) => {
  return catchAsync(async (req, res, next) => {
    const header = req.headers?.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      throw new AppError(401, "Unauthorized");
    }
    const idToken = header.slice("Bearer ".length).trim();
    if (!idToken) {
      throw new AppError(401, "Unauthorized");
    }

    let decodedUser;
    try {
      decodedUser = await getAuth().verifyIdToken(idToken);
    } catch {
      throw new AppError(401, "Unauthorized");
    }

    if (!decodedUser?.email || typeof decodedUser.email !== "string") {
      throw new AppError(401, "Unauthorized");
    }

    if (!usersCollection) {
      throw new AppError(500, "Auth service not initialized");
    }

    const dbUser = await usersCollection.findOne({ email: decodedUser.email });
    const role = typeof dbUser?.role === "string" ? dbUser.role : undefined;

    req.user = {
      email: decodedUser.email,
      role,
    };

    if (roles.length > 0 && (!role || !roles.includes(role))) {
      throw new AppError(403, "Forbidden");
    }

    next();
  });
};

export default auth;
