const indexes = [
  { collection: "Playground", index: { name: "Playground_owner_created_id", key: { userId: 1, createdAt: -1, _id: -1 } } },
  { collection: "StarMark", index: { name: "StarMark_playground", key: { playgroundId: 1 } } },
  { collection: "AiGeneration", index: { name: "AiGeneration_playground", key: { playgroundId: 1 } } },
  ...["UsageBucket", "ResourceLease", "AiGeneration"].map((collection) => ({ collection, index: { name: collection + "_expiry", key: { expiresAt: 1 }, expireAfterSeconds: 0 } })),
];

async function applyIndexPlan(client) {
  for (const { collection, index } of indexes) {
    let existing = [];
    const collections = await client.$runCommandRaw({ listCollections: 1, filter: { name: collection }, nameOnly: true, cursor: {} });
    if (collections.cursor.firstBatch.length) existing = (await client.$runCommandRaw({ listIndexes: collection, cursor: {} })).cursor.firstBatch;
    const named = existing.find((candidate) => candidate.name === index.name);
    if (named) {
      if (JSON.stringify(named.key) !== JSON.stringify(index.key) || named.unique || named.partialFilterExpression || named.sparse) throw new Error("An index with the planned name has different options. Review it manually.");
      if (index.expireAfterSeconds === 0 && named.expireAfterSeconds !== 0) await client.$runCommandRaw({ collMod: collection, index: { name: index.name, expireAfterSeconds: 0 } });
    } else {
      if (existing.some((candidate) => JSON.stringify(candidate.key) === JSON.stringify(index.key))) throw new Error("An equivalent index has a different name. Review it before applying this plan.");
      await client.$runCommandRaw({ createIndexes: collection, indexes: [index] });
    }
  }
}
module.exports = { indexes, applyIndexPlan };
