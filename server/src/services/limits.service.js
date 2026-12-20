import { USER_STATUS } from '@capms/shared';
import { Client, Company, StoredFile, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';

const GB = 1024 ** 3;
const round2 = (n) => Math.round(n * 100) / 100;

/** People who take up a seat: everyone at the firm except deactivated users. */
export const seatsUsed = (companyId) => User.countDocuments({ companyId, status: { $ne: USER_STATUS.INACTIVE } });

export async function storageUsed(companyId) {
  const [row] = await StoredFile.aggregate([{ $match: { companyId } }, { $group: { _id: null, bytes: { $sum: '$size' } } }]);
  return row?.bytes || 0;
}

/** Inactive clients do not count. */
export const clientsUsed = (companyId) => Client.countDocuments({ companyId, status: 'active' });

/** A limit of 0 means the plan sets none. */
export async function usageOf(companyId) {
  const [users, bytes, clients] = await Promise.all([seatsUsed(companyId), storageUsed(companyId), clientsUsed(companyId)]);
  return { users, storageBytes: bytes, storageGb: round2(bytes / GB), clients };
}

/** Read fresh: another request may have changed the plan. */
const limitsOf = async (companyId) => (await Company.findById(companyId).select('limits').lean())?.limits || {};

export async function assertSeatFree(companyId) {
  const { maxEmployees } = await limitsOf(companyId);
  if (maxEmployees && (await seatsUsed(companyId)) >= maxEmployees) {
    throw ApiError.forbidden(`Your plan allows ${maxEmployees} users and all are in use. Deactivate someone or upgrade your plan.`, { code: 'SEAT_LIMIT' });
  }
}

/** `adding` is how many clients are about to become active. */
export async function assertClientsFree(companyId, adding = 1) {
  const { maxClients } = await limitsOf(companyId);
  if (!maxClients) return;
  const used = await clientsUsed(companyId);
  if (used + adding > maxClients) {
    throw ApiError.forbidden(`Your plan allows ${maxClients} active clients and you have ${used}. Deactivate some or upgrade your plan.`, { code: 'CLIENT_LIMIT' });
  }
}

export async function assertStorageFree(companyId, bytes) {
  const { storageGb } = await limitsOf(companyId);
  if (storageGb && (await storageUsed(companyId)) + bytes > storageGb * GB) {
    throw ApiError.forbidden(`Your plan includes ${storageGb} GB of storage and this file does not fit. Delete files or upgrade your plan.`, { code: 'STORAGE_LIMIT' });
  }
}
