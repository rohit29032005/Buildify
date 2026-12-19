// Explicit in-memory substitute for MongoDB at the transaction boundary.
// The production database module is never loaded by this fixture.
const clone = (value) => structuredClone(value);
const same = (a, b) => a instanceof Date || b instanceof Date || Object.prototype.toString.call(a) === "[object Date]" || Object.prototype.toString.call(b) === "[object Date]" ? Number(a) === Number(b) : a === b;
function matches(row, where) {
  if (!row) return false;
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return value.some((part) => matches(row, part));
    if (key === "AND") return value.every((part) => matches(row, part));
    if (value && typeof value === "object" && Object.prototype.toString.call(value) !== "[object Date]") {
      if ("lt" in value) return row[key] < value.lt;
      if ("lte" in value) return row[key] <= value.lte;
      if ("gt" in value) return row[key] > value.gt;
      if ("gte" in value) return row[key] >= value.gte;
      if ("in" in value) return value.in.some((item) => same(row[key], item));
      if ("isSet" in value) return Object.hasOwn(row, key) === value.isSet;
    }
    return same(row[key], value);
  });
}

function attachUsageDatabase(db, projects = new Map(), extraMaps = []) {
  const buckets = new Map(), leases = new Map(), generations = new Map();
  const maps = [buckets, leases, generations, projects, ...extraMaps];
  const calls = [];
  function model(records, name) {
    return {
      async findUnique({ where }) { calls.push([name, "find", clone(where)]); return clone([...records.values()].find((row) => matches(row, where)) ?? null); },
      async upsert({ where, create, update }) {
        const current = records.get(where.id);
        if (current) { Object.assign(current, clone(update)); return clone(current); }
        records.set(create.id, clone(create)); return clone(create);
      },
      async create({ data }) {
        if (records.has(data.id)) throw Object.assign(new Error("Duplicate key"), { code: "P2002" });
        const record = clone(data);
        if (record.playground) {
          const connection = record.playground.connect;
          if (projects.size && !matches(projects.get(connection.id), connection)) throw Object.assign(new Error("Missing owner"), { code: "P2025" });
          record.playgroundId = connection.id; delete record.playground;
        }
        records.set(record.id, record); return clone(record);
      },
      async updateMany({ where, data }) {
        let count = 0;
        for (const record of records.values()) if (matches(record, where)) {
          for (const [key, value] of Object.entries(data)) record[key] = value && typeof value === "object" && "increment" in value ? record[key] + value.increment : clone(value);
          count++;
        }
        return { count };
      },
      async update({ where, data }) {
        const record = [...records.values()].find((row) => matches(row, where));
        if (!record) throw Object.assign(new Error("Not found"), { code: "P2025" });
        Object.assign(record, clone(data)); return clone(record);
      },
      async deleteMany({ where }) {
        let count = 0;
        for (const [id, row] of records) if (matches(row, where)) { records.delete(id); count++; }
        return { count };
      },
    };
  }
  db.usageBucket = model(buckets, "bucket"); db.resourceLease = model(leases, "lease"); db.aiGeneration = model(generations, "generation");
  db.user ??= {};
  db.user.update ??= async ({ where }) => ({ id: where.id });
  db.playground ??= {};
  db.playground.count ??= async ({ where }) => [...projects.values()].filter((row) => matches(row, where)).length;
  let tail = Promise.resolve();
  db.$transaction = async (work) => {
    const previous = tail; let release;
    tail = new Promise((resolve) => { release = resolve; });
    await previous;
    const snapshots = maps.map((map) => clone([...map]));
    try { return await work(db); }
    catch (error) { maps.forEach((map, index) => { map.clear(); for (const [key, value] of snapshots[index]) map.set(key, value); }); throw error; }
    finally { release(); }
  };
  return { db, buckets, leases, generations, calls };
}
module.exports = { attachUsageDatabase, matches };
