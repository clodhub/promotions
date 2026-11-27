// The shop's promotions kept in a records store: created and edited by the owner, switched on and off by hand or on
// their schedule, listed for the storefront.
import {
  checkValues, installedSettings, settingsFrom, validatePromotionInput, type InputCode, type Promotion, type PromotionSettings,
  type PromotionValues,
} from "../web/promotions.ts";

export const PROMOTIONS_COLLECTION = "promotions";

// The part of the records class's interface used here; the application passes its records store.
type Filter = Record<string, unknown>;
type Update = { $set?: Record<string, unknown>; $unset?: Record<string, unknown>; $inc?: Record<string, number> };
type FindOptions = { sort?: Record<string, 1 | -1>; skip?: number; limit?: number; projection?: Record<string, 0 | 1> };
export type PromotionsCollection = {
  insertOne(doc: Record<string, unknown>): Promise<{ insertedId: string }>;
  findOne(filter?: Filter, options?: FindOptions): Promise<Record<string, unknown> | null>;
  find(filter?: Filter, options?: FindOptions): Promise<Record<string, unknown>[]>;
  updateMany(filter: Filter, update: Update): Promise<{ matchedCount: number; modifiedCount: number }>;
  findOneAndUpdate(filter: Filter, update: Update, options?: { returnDocument?: "before" | "after" }): Promise<Record<string, unknown> | null>;
  deleteOne(filter: Filter): Promise<{ deletedCount: number }>;
  createIndexes(indexes: Array<{ key: Record<string, 1 | -1> }>): Promise<void>;
};
export type RecordsStore = { collection(name: string): PromotionsCollection };

export type PromotionsOptions = {
  records: RecordsStore;
  now?: () => Date;
  settings?: Partial<Record<keyof PromotionSettings, unknown>>;
};

type NotFound = { ok: false; code: "NOT_FOUND" };
const NOT_FOUND: NotFound = { ok: false, code: "NOT_FOUND" };

export function createPromotions(options: PromotionsOptions) {
  const settings = settingsFrom({ ...installedSettings(), ...options.settings });
  const now = options.now ?? (() => new Date());
  const promotions = options.records.collection(PROMOTIONS_COLLECTION);
  const read = (doc: Record<string, unknown> | null) => doc as Promotion | null;
  const id = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);

  // Due starts switch on, due ends switch off. A promotion whose start and end have both passed stays off.
  async function applySchedules(): Promise<{ activated: number; deactivated: number }> {
    const at = now();
    const on = await promotions.updateMany(
      { activateAt: { $ne: null, $lte: at }, active: false, $or: [{ deactivateAt: null }, { deactivateAt: { $gt: at } }] },
      { $set: { active: true, updatedAt: at } },
    );
    const off = await promotions.updateMany({ deactivateAt: { $ne: null, $lte: at }, active: true }, { $set: { active: false, updatedAt: at } });
    return { activated: on.modifiedCount, deactivated: off.modifiedCount };
  }

  return {
    settings,
    async ensureIndexes(): Promise<void> {
      await promotions.createIndexes([{ key: { active: 1, createdAt: -1 } }]);
    },
    applySchedules,
    // Newest first, after applying the schedules; the storefront asks for active ones only.
    async list(filter: { activeOnly?: boolean } = {}): Promise<Promotion[]> {
      await applySchedules();
      return (await promotions.find(filter.activeOnly ? { active: true } : {}, { sort: { createdAt: -1 } })) as Promotion[];
    },
    // The newest active promotions for the home page.
    async featured(limit: number = settings.featuredCount): Promise<Promotion[]> {
      if (!Number.isInteger(limit) || limit < 1) throw new RangeError("limit is a whole number of at least 1");
      await applySchedules();
      return (await promotions.find({ active: true }, { sort: { createdAt: -1 }, limit })) as Promotion[];
    },
    // One promotion for the storefront: an inactive one is refused (the source answered 410).
    async get(promotionId: unknown): Promise<{ ok: true; promotion: Promotion } | { ok: false; code: "NOT_FOUND" | "INACTIVE" }> {
      await applySchedules();
      const key = id(promotionId);
      const promotion = key === null ? null : read(await promotions.findOne({ _id: key }));
      if (!promotion) return NOT_FOUND;
      if (!promotion.active) return { ok: false, code: "INACTIVE" };
      return { ok: true, promotion };
    },
    // A new promotion starts switched off; its schedule or setActive switches it on.
    async create(input: unknown): Promise<{ ok: true; promotion: Promotion } | { ok: false; code: InputCode }> {
      const checked = validatePromotionInput(input, settings);
      if (!checked.ok) return checked;
      const at = now();
      const doc = { ...checked.value, active: false, createdAt: at, updatedAt: at };
      const { insertedId } = await promotions.insertOne(doc);
      return { ok: true, promotion: { _id: insertedId, ...doc } };
    },
    // Changes the fields given; the result must still cover something and end after it starts.
    async update(promotionId: unknown, input: unknown): Promise<{ ok: true; promotion: Promotion } | { ok: false; code: InputCode | "NOT_FOUND" }> {
      const checked = validatePromotionInput(input, settings, true);
      if (!checked.ok) return checked;
      const key = id(promotionId);
      const current = key === null ? null : read(await promotions.findOne({ _id: key }));
      if (!current || key === null) return NOT_FOUND;
      const problem = checkValues({ ...current, ...checked.value } as PromotionValues);
      if (problem) return { ok: false, code: problem };
      const promotion = read(await promotions.findOneAndUpdate({ _id: key }, { $set: { ...checked.value, updatedAt: now() } }, { returnDocument: "after" }));
      return promotion ? { ok: true, promotion } : NOT_FOUND;
    },
    async remove(promotionId: unknown): Promise<{ ok: true } | NotFound> {
      const key = id(promotionId);
      if (key === null) return NOT_FOUND;
      const { deletedCount } = await promotions.deleteOne({ _id: key });
      return deletedCount === 1 ? { ok: true } : NOT_FOUND;
    },
    // Switching by hand also clears a start (when switching off) or an end (when switching on) that has already passed,
    // so the next schedule check does not undo it.
    async setActive(promotionId: unknown, active: unknown): Promise<{ ok: true; promotion: Promotion } | { ok: false; code: "NOT_FOUND" | "MISSING_FIELDS" }> {
      if (typeof active !== "boolean") return { ok: false, code: "MISSING_FIELDS" };
      const key = id(promotionId);
      const current = key === null ? null : read(await promotions.findOne({ _id: key }));
      if (!current || key === null) return NOT_FOUND;
      const at = now();
      const change: Record<string, unknown> = { active, updatedAt: at };
      const passed = (value: Date | null) => value !== null && value.getTime() <= at.getTime();
      if (!active && passed(current.activateAt)) change.activateAt = null;
      if (active && passed(current.deactivateAt)) change.deactivateAt = null;
      const promotion = read(await promotions.findOneAndUpdate({ _id: key }, { $set: change }, { returnDocument: "after" }));
      return promotion ? { ok: true, promotion } : NOT_FOUND;
    },
  };
}

export type Promotions = ReturnType<typeof createPromotions>;
