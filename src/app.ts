import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import { MongoClient } from "mongodb";
import fileUpload from "express-fileupload";
import { cert, initializeApp, ServiceAccount } from "firebase-admin/app";
import config from "./app/config";
import auth, { initAuth } from "./app/middlewares/auth";
import useMongoId from "./app/utils/useMongoId";
import catchAsync from "./app/utils/catchAsync";
import AppError from "./app/utils/AppError";
import {
  optionalString,
  requireString,
  sanitizeBody,
} from "./app/utils/validators";

const app = express();

const port = config.port || 8000;

//  firebase admin initialization
initializeApp({
  credential: cert(
    JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT as string) as ServiceAccount,
  ),
});

// middle ware
app.use(cors());
app.use(express.json());
app.use(fileUpload());

// mongo client
const client = new MongoClient(config.uri);

async function run() {
  try {
    await client.connect();
    const database = client.db("urbanServices");
    const usersCollection = database.collection("users");
    const workersCollection = database.collection("workers");
    const servicesCollection = database.collection("services");
    const hiredCollection = database.collection("hired");
    const jobApplicationsCollection = database.collection("jobApplications");
    const messagesCollection = database.collection("messages");

    initAuth(usersCollection);

    // user routes
    // get saved user
    app.get(
      "/users/:email",
      auth(),
      catchAsync(async (req, res) => {
        const email = requireString(req.params.email, "email");
        if (req.user.email !== email && req.user.role !== "admin") {
          throw new AppError(403, "Forbidden");
        }
        const user = await usersCollection.findOne({ email });
        res.json(user);
      }),
    );

    // post user
    app.post(
      "/users",
      auth(),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        if (body.email !== undefined) {
          const email = requireString(body.email, "email");
          if (email !== req.user.email) {
            throw new AppError(403, "Forbidden");
          }
        }
        const { role: _role, _id: _id, ...safeBody } = body;
        const result = await usersCollection.insertOne({
          ...safeBody,
          email: req.user.email,
          role: "user",
        });
        res.json(result);
      }),
    );

    // update user
    app.put(
      "/users",
      auth(),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        if (body.email !== undefined) {
          const email = requireString(body.email, "email");
          if (email !== req.user.email) {
            throw new AppError(403, "Forbidden");
          }
        }
        const { role: _role, _id: _id, ...safeBody } = body;
        const safeUser = { ...safeBody, email: req.user.email };
        const getUser = await usersCollection.findOne({
          email: req.user.email,
        });
        const updateFields =
          getUser && getUser.role ? safeUser : { ...safeUser, role: "user" };
        const result = await usersCollection.updateOne(
          { email: req.user.email },
          { $set: updateFields },
          { upsert: true },
        );
        res.json(result);
      }),
    );

    // update user to admin
    app.put(
      "/users/admin",
      auth("admin"),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const email = requireString(body.email, "email");
        const filter = { email };
        const updateDoc = { $set: { role: "admin" } };
        const result = await usersCollection.updateOne(filter, updateDoc);
        res.json(result);
      }),
    );

    // get all users
    app.get(
      "/users",
      auth("admin"),
      catchAsync(async (req, res) => {
        const result = await usersCollection.find({}).toArray();
        res.json(result);
      }),
    );

    // worker methods
    // add worker (admin) or submit pending to-let listing (user)
    app.post(
      "/workers",
      auth("admin", "user"),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const { _id: _id, ...safeBody } = body;
        if (req.user.role === "admin") {
          const result = await workersCollection.insertOne(safeBody);
          res.json(result);
          return;
        }
        if (safeBody.category !== "toLet") {
          throw new AppError(403, "Forbidden");
        }
        const result = await workersCollection.insertOne({
          ...safeBody,
          category: "toLet",
          email: req.user.email,
          applicationStatus: "Pending",
        });
        res.json(result);
      }),
    );

    // get worker
    app.get(
      "/worker/:id",
      catchAsync(async (req, res) => {
        const id = useMongoId(req.params.id);
        const result = await workersCollection.findOne({
          _id: id,
          $or: [
            { category: { $ne: "toLet" } },
            { applicationStatus: "Approved" },
          ],
        });
        res.json(result);
      }),
    );

    // get available workers with role & free workers & tolets
    app.get(
      "/workers",
      catchAsync(async (req, res) => {
        const role = optionalString(req.query.role, "role");
        const filter = optionalString(req.query.filter, "filter");
        let result;
        if ((role === "undefined" || role === undefined) && !filter) {
          result = await workersCollection
            .find({ category: { $ne: "toLet" } })
            .toArray();
        } else if ((role === "undefined" || role === undefined) && filter) {
          result = await workersCollection
            .find({
              $and: [
                { category: { $ne: "toLet" } },
                {
                  $or: [{ skill: filter }, { workingStatus: filter }],
                },
              ],
            })
            .toArray();
        } else if (role === "toLet") {
          result = await workersCollection
            .find({
              $and: [{ applicationStatus: "Approved" }, { category: "toLet" }],
            })
            .toArray();
        } else if (role !== "toLet" && !filter) {
          result = await workersCollection.find({ category: role }).toArray();
        } else {
          result = await workersCollection
            .find({
              $and: [
                { category: role },
                {
                  $or: [{ skill: filter }, { workingStatus: filter }],
                },
              ],
            })
            .toArray();
        }
        res.json(result);
      }),
    );

    // get workers for admins
    app.get(
      "/workers/:role",
      auth("admin"),
      catchAsync(async (req, res) => {
        const role = requireString(req.params.role, "role");
        const result = await workersCollection
          .find({ category: role })
          .toArray();
        res.json(result);
      }),
    );

    // delete worker
    app.delete(
      "/workers",
      auth("admin"),
      catchAsync(async (req, res) => {
        const email = requireString(req.query.email, "email");
        const result = await workersCollection.deleteOne({ email });
        await usersCollection.deleteOne({ email });
        res.json({ ...result });
      }),
    );

    // working status
    app.put(
      "/workingStatus",
      auth(),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const status = requireString(body.status, "status");
        const email = optionalString(body.email, "email");
        const id = body.id !== undefined ? useMongoId(body.id) : undefined;
        const workerStatus =
          status === "Working" ||
          status === "Not Working" ||
          status === "Busy"
            ? "Busy"
            : "Free";

        if (req.user.role === "admin") {
          if (!email && !id) {
            throw new AppError(400, "Missing email or id");
          }
          if (email) {
            await workersCollection.updateOne(
              { email },
              { $set: { workingStatus: workerStatus } },
            );
          }
          if (id) {
            await hiredCollection.updateOne(
              { _id: id },
              { $set: { workingStatus: status } },
            );
          }
          res.json({ message: "Updated" });
          return;
        }

        if (!id) {
          throw new AppError(400, "Invalid id");
        }
        const hiredDoc = await hiredCollection.findOne({ _id: id });
        if (!hiredDoc) {
          throw new AppError(404, "Booking not found");
        }
        if (
          req.user.email !== hiredDoc.workerEmail &&
          req.user.email !== hiredDoc.customerEmail
        ) {
          throw new AppError(403, "Forbidden");
        }
        if (email !== undefined && email !== hiredDoc.workerEmail) {
          throw new AppError(403, "Forbidden");
        }
        if (typeof hiredDoc.workerEmail === "string") {
          await workersCollection.updateOne(
            { email: hiredDoc.workerEmail },
            { $set: { workingStatus: workerStatus } },
          );
        }
        await hiredCollection.updateOne(
          { _id: id },
          { $set: { workingStatus: status } },
        );
        res.json({ message: "Updated" });
      }),
    );

    // all workers
    app.get(
      "/allWorkers",
      auth("admin"),
      catchAsync(async (req, res) => {
        const result = await workersCollection.find({}).toArray();
        res.json(result);
      }),
    );

    // service methods
    // save service
    app.post(
      "/services",
      auth("admin"),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const { _id: _id, ...safeBody } = body;
        const result = await servicesCollection.insertOne(safeBody);
        res.json(result);
      }),
    );

    // get services by category
    app.get(
      "/services/:service",
      catchAsync(async (req, res) => {
        const service = requireString(req.params.service, "service");
        const result = await servicesCollection
          .find({ category: service })
          .toArray();
        res.json(result);
      }),
    );

    // delete service
    app.delete(
      "/services",
      auth("admin"),
      catchAsync(async (req, res) => {
        const id = useMongoId(req.query.id);
        const result = await servicesCollection.deleteOne({
          _id: id,
        });
        res.json(result);
      }),
    );

    // hire route
    app.post(
      "/hired",
      auth(),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const { _id: _id, ...safeBody } = body;
        const result = await hiredCollection.insertOne({
          ...safeBody,
          customerEmail: req.user.email,
          workingStatus: "Pending",
          workingProgress: "0%",
        });
        res.json(result);
      }),
    );

    // get booked workers for customers
    app.get(
      "/hired",
      auth(),
      catchAsync(async (req, res) => {
        const email = requireString(req.query.email, "email");
        if (req.user.email !== email && req.user.role !== "admin") {
          throw new AppError(403, "Forbidden");
        }
        const result = await hiredCollection
          .find({ customerEmail: email })
          .toArray();
        res.json(result);
      }),
    );

    // get all hired workers
    app.get(
      "/allHiredWorkers",
      auth("admin"),
      catchAsync(async (req, res) => {
        const result = await hiredCollection.find({}).toArray();
        res.json(result);
      }),
    );

    // save job application
    app.post(
      "/apply",
      auth(),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const { _id: _id, ...safeBody } = body;
        const result = await jobApplicationsCollection.insertOne({
          ...safeBody,
          email: req.user.email,
          applicationStatus: "applied",
        });
        res.json(result);
      }),
    );

    // job applications
    app.get(
      "/applications",
      auth("admin"),
      catchAsync(async (req, res) => {
        const applications = await jobApplicationsCollection
          .find({ applicationStatus: "applied" })
          .toArray();
        res.json(applications);
      }),
    );

    // update application status
    app.put(
      "/application",
      auth("admin"),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const email = requireString(body.email, "email");
        const { name, phone, location, experience, skill, category, src } =
          body;
        const result1 = await jobApplicationsCollection.updateOne(
          { email },
          { $set: { applicationStatus: "approved" } },
        );
        let result2;
        let result3;
        if (result1.modifiedCount > 0) {
          result2 = await usersCollection.updateOne(
            { email },
            { $set: { role: "worker" } },
          );
          result3 = await workersCollection.updateOne(
            { email },
            {
              $set: {
                name,
                email,
                phone,
                location,
                experience,
                skill,
                category,
                src,
                workingStatus: "Free",
              },
            },
            { upsert: true },
          );
        }
        res.json({ ...result1, ...result2, ...result3 });
      }),
    );

    // delete application
    app.delete(
      "/application",
      auth("admin"),
      catchAsync(async (req, res) => {
        const email = requireString(req.query.email, "email");
        const result1 = await jobApplicationsCollection.deleteOne({ email });
        res.json({ ...result1 });
      }),
    );

    // work routes
    // handle complete work
    app.put(
      "/complete",
      auth(),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const id = useMongoId(body.id);
        const hiredDoc = await hiredCollection.findOne({ _id: id });
        if (!hiredDoc) {
          throw new AppError(404, "Booking not found");
        }
        if (
          req.user.role !== "admin" &&
          req.user.email !== hiredDoc.workerEmail &&
          req.user.email !== hiredDoc.customerEmail
        ) {
          throw new AppError(403, "Forbidden");
        }
        const result = await hiredCollection.updateOne(
          { _id: id },
          { $set: { workingProgress: "100%" } },
        );
        res.json(result);
      }),
    );

    // work request
    app.get(
      "/work",
      auth(),
      catchAsync(async (req, res) => {
        const email = requireString(req.query.email, "email");
        if (req.user.email !== email && req.user.role !== "admin") {
          throw new AppError(403, "Forbidden");
        }
        const result = await hiredCollection
          .find({ workerEmail: email })
          .toArray();
        res.json(result);
      }),
    );

    //  tolet routes
    // get all tolets
    app.get(
      "/allToLets",
      auth("admin"),
      catchAsync(async (req, res) => {
        const result = await workersCollection
          .find({ category: "toLet" })
          .toArray();
        res.json(result);
      }),
    );

    // delete a tolet
    app.delete(
      "/toLet/delete",
      auth(),
      catchAsync(async (req, res) => {
        const id = useMongoId(req.query.id);
        const doc = await workersCollection.findOne({
          _id: id,
          category: "toLet",
        });
        if (!doc) {
          throw new AppError(404, "To-Let not found");
        }
        if (req.user.role !== "admin" && doc.email !== req.user.email) {
          throw new AppError(403, "Forbidden");
        }
        const result = await workersCollection.deleteOne({
          _id: id,
          category: "toLet",
        });
        res.json(result);
      }),
    );

    // get tolets for customers & admin
    app.get(
      "/toLets",
      auth(),
      catchAsync(async (req, res) => {
        const status = optionalString(req.query.status, "status");
        let result;
        if (status === "Pending") {
          if (req.user.role !== "admin") {
            throw new AppError(403, "Forbidden");
          }
          result = await workersCollection
            .find({
              $and: [
                { category: "toLet" },
                {
                  $or: [
                    { applicationStatus: "Pending" },
                    { applicationStatus: { $exists: false } },
                  ],
                },
              ],
            })
            .toArray();
        } else {
          const email = requireString(req.query.email, "email");
          if (req.user.email !== email && req.user.role !== "admin") {
            throw new AppError(403, "Forbidden");
          }
          result = await workersCollection
            .find({ $and: [{ email }, { category: "toLet" }] })
            .toArray();
        }
        res.json(result);
      }),
    );

    // approve toLet applications
    app.put(
      "/toLet",
      auth("admin"),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const id = useMongoId(body.id);
        const result = await workersCollection.updateOne(
          { _id: id, category: "toLet" },
          { $set: { applicationStatus: "Approved" } },
        );
        res.json(result);
      }),
    );

    // delete toLet Application
    app.delete(
      "/toLet",
      auth("admin"),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const id = useMongoId(body.id);
        const result = await workersCollection.deleteOne({
          _id: id,
          category: "toLet",
        });
        res.json(result);
      }),
    );

    // customer messages
    // get all message for admins
    app.get(
      "/messages",
      auth("admin"),
      catchAsync(async (req, res) => {
        const result = await messagesCollection.find({}).toArray();
        res.json(result);
      }),
    );

    // save message
    app.post(
      "/messages",
      auth("user"),
      catchAsync(async (req, res) => {
        const body = sanitizeBody(req.body);
        const { _id: _id, ...safeBody } = body;
        const result = await messagesCollection.insertOne(safeBody);
        res.json(result);
      }),
    );
  } finally {
    app.get("/", (req, res) => {
      res.send("Welcome to Urban services server");
    });

    app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({
          message: err.message,
        });
        return;
      }
      if (
        err &&
        typeof err === "object" &&
        "status" in err &&
        typeof (err as { status: unknown }).status === "number" &&
        (err as { status: number }).status === 400
      ) {
        res.status(400).json({
          message: "Bad Request",
        });
        return;
      }
      res.status(500).json({
        message: "Internal Server Error",
      });
    });

    app.listen(port, () => {
      console.log("port running at localhost:", port);
    });
  }
}
run().catch(console.dir);
