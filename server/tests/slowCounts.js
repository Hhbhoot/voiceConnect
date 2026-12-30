// Loaded into the server by unreadRace.js: the database's answers about unread
// messages take a while, so that messages arrive in between
import mongoose from "mongoose";

const DELAY = 25;

const slowDown = ({ prototype }, isSlow) => {
  const { exec } = prototype;
  prototype.exec = async function (...args) {
    const result = await exec.apply(this, args);
    if (isSlow(this)) {
      await new Promise((resolve) => setTimeout(resolve, DELAY));
    }
    return result;
  };
};

slowDown(
  mongoose.Query,
  (query) =>
    query.model.modelName === "Message" &&
    query.op === "findOne" &&
    "hiddenStatus" in query.getFilter(),
);
slowDown(
  mongoose.Aggregate,
  (aggregate) => aggregate.model().modelName === "Group",
);
