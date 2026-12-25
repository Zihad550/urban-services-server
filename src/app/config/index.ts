import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(process.cwd(), ".env"), quiet: true });

export default {
  port: process.env.PORT as string,
  uri: process.env.URI as string,
};
