import catchAsync from "../utils/catchAsync";
import { getAuth } from "firebase-admin/auth";

const auth = () => {
  return catchAsync(async (req, res, next) => {
    if (req.headers?.authorization?.startsWith("Bearer ")) {
      const idToken = req.headers.authorization.split(" ")[1];
      const decodedUser = await getAuth().verifyIdToken(idToken);
      if (!decodedUser?.email) throw new Error("User not found!");
      req.user = {
        email: decodedUser.email,
      };
    }
    next();
  });
};

export default auth;
