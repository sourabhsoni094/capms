import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MODULE_LIST, ROLES, USER_STATUS, COMPANY_STATUS } from '@capms/shared';
import { requestContext } from '../config/context.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { AuditLog, Company, Counter, Coupon, LetterTemplate, LoginHistory, OneTimeToken, Plan, PlanPayment, RefreshToken, Role, Setting, Subscription, User } from '../models/index.js';
import { loadSettings } from '../services/settings.service.js';
import { seedBilling } from './seedBilling.js';
import { computeEntitlements } from '../services/entitlement.service.js';

export const DEMO_PASSWORD = 'Demo@12345';

const DEMO_COMPANIES = [
  {
    name: 'Sharma & Associates',
    email: 'owner@sharma-ca.test',
    owner: 'Rakesh Sharma',
    gstin: '27AAACS1234A1Z5',
    pan: 'AAACS1234A',
    city: 'Mumbai',
    plan: 'Enterprise',
    state: 'Maharashtra',
    employees: [
      ['Priya Nair', 'priya@sharma-ca.test', 'Manager'],
      ['Arjun Mehta', 'arjun@sharma-ca.test', 'Article Assistant'],
      ['Neha Kulkarni', 'neha@sharma-ca.test', 'Accountant'],
    ],
  },
  {
    name: 'Iyer Patel & Co',
    email: 'owner@iyerpatel.test',
    owner: 'Lakshmi Iyer',
    gstin: '29AAFCI5678B1Z2',
    pan: 'AAFCI5678B',
    city: 'Bengaluru',
    plan: 'Professional',
    state: 'Karnataka',
    employees: [
      ['Vikram Rao', 'vikram@iyerpatel.test', 'Manager'],
      ['Sana Khan', 'sana@iyerpatel.test', 'Article Assistant'],
    ],
  },
];

const PLAN_DEFS = [
  {
    name: 'Starter',
    description: 'For small practices getting organised',
    priceMonthly: 999,
    priceYearly: 9990,
    trialDays: 14,
    maxEmployees: 5,
    maxClients: 100,
    storageGb: 5,
    modules: ['users', 'attendance', 'leave', 'tasks', 'workboard', 'clients', 'settings'],
    features: ['Up to 5 staff', 'Compliance task calendar', 'Client master'],
    displayOrder: 1,
  },
  {
    name: 'Professional',
    description: 'Billing, timesheets and payroll for growing firms',
    priceMonthly: 2499,
    priceYearly: 24990,
    trialDays: 14,
    maxEmployees: 25,
    maxClients: 750,
    storageGb: 50,
    modules: ['users', 'roles', 'attendance', 'leave', 'timesheet', 'payroll', 'tasks', 'workboard', 'clients', 'billing', 'settings'],
    features: ['Up to 25 staff', 'GST invoicing', 'Timesheets & payroll', 'Custom roles'],
    displayOrder: 2,
    isPopular: true,
  },
  {
    name: 'Enterprise',
    description: 'Everything, for multi-partner firms',
    priceMonthly: 5999,
    priceYearly: 59990,
    trialDays: 30,
    maxEmployees: 200,
    maxClients: 5000,
    storageGb: 500,
    modules: [...MODULE_LIST],
    features: ['Up to 200 staff', 'My Drive (500 GB)', 'HR letters', 'Priority support'],
    displayOrder: 3,
  },
];

const ROLE_TEMPLATES = {
  Partner: { description: 'Firm partner with broad access', permissions: MODULE_LIST.flatMap((m) => [`${m}.view`, `${m}.create`, `${m}.edit`]) },
  Manager: {
    description: 'Manages team work, approvals and clients',
    permissions: [
      'users.view', 'attendance.view', 'attendance.approve', 'leave.view', 'leave.approve',
      'timesheet.view', 'timesheet.approve', 'tasks.view', 'tasks.create', 'tasks.edit', 'tasks.assign',
      'workboard.view', 'clients.view', 'clients.create', 'clients.edit', 'billing.view', 'drive.view', 'drive.create',
    ],
  },
  'Article Assistant': { description: 'Trainee working on assigned tasks', permissions: ['clients.view', 'drive.view', 'drive.create'] },
  Accountant: {
    description: 'Handles billing and payroll',
    permissions: ['clients.view', 'billing.view', 'billing.create', 'billing.edit', 'billing.send', 'billing.record_payment', 'payroll.view', 'payroll.generate'],
  },
};

export async function seed({ wipe = true } = {}) {
  return requestContext.runUnscoped(async () => {
    if (env.isProd) throw new Error('Refusing to run the demo seed in production');
    if (wipe) {
      await Promise.all(
        [User, Company, Role, RefreshToken, OneTimeToken, LoginHistory, AuditLog, Plan, Coupon, Subscription, PlanPayment, Counter, Setting, LetterTemplate].map((M) => M.deleteMany({})),
      );
      await loadSettings();
    }

    const admin = await User.create({
      name: 'Platform Admin',
      email: process.env.SEED_ADMIN_EMAIL || 'admin@capms.local',
      password: process.env.SEED_ADMIN_PASSWORD || 'Admin@12345',
      role: ROLES.ADMIN,
      emailVerified: true,
    });

    // Platform staff with limited roles, to demo the Admin permission checks.
    const supportRole = await Role.create({
      name: 'Support Executive', scope: 'platform', description: 'Helps firms; no money or plan changes',
      permissions: ['companies.view', 'companies.impersonate', 'plans.view', 'payments.view'],
    });
    await Role.create({
      name: 'Accounts', scope: 'platform', description: 'Plan payments and refunds',
      permissions: ['companies.view', 'payments.view', 'payments.refund', 'payments.export'],
    });
    await User.create({
      name: 'Meera Joshi', email: 'meera@capms.local', password: DEMO_PASSWORD, role: ROLES.ADMIN, roleId: supportRole._id, emailVerified: true, createdBy: admin._id,
    });

    const plans = {};
    for (const def of PLAN_DEFS) plans[def.name] = await Plan.create({ ...def, createdBy: admin._id });
    await Coupon.create({
      code: 'WELCOME20',
      description: '20% off the first payment',
      type: 'percent',
      value: 20,
      maxRedemptions: 100,
      createdBy: admin._id,
    });

    const yearAhead = new Date(Date.now() + 365 * 86_400_000);
    for (const def of DEMO_COMPANIES) {
      const company = await Company.create({
        name: def.name,
        email: def.email,
        gstin: def.gstin,
        pan: def.pan,
        address: { city: def.city, state: def.state, country: 'India' },
        status: COMPANY_STATUS.ACTIVE,
        subscriptionStatus: 'active',
        planExpiresAt: yearAhead,
        planId: plans[def.plan]._id,
        billingCycle: 'yearly',
        ...computeEntitlements(plans[def.plan]),
        createdBy: admin._id,
      });
      const owner = await User.create({
        name: def.owner,
        email: def.email,
        password: DEMO_PASSWORD,
        role: ROLES.COMPANY,
        isOwner: true,
        emailVerified: true,
        companyId: company._id,
      });
      company.ownerId = owner._id;
      await company.save();

      const roles = {};
      for (const [name, tpl] of Object.entries(ROLE_TEMPLATES)) {
        roles[name] = await Role.create({ ...tpl, name, scope: 'company', companyId: company._id, createdBy: owner._id });
      }
      for (const [name, email, roleName] of def.employees) {
        await User.create({
          name,
          email,
          password: DEMO_PASSWORD,
          role: ROLES.EMPLOYEE,
          roleId: roles[roleName]._id,
          status: USER_STATUS.ACTIVE,
          emailVerified: true,
          companyId: company._id,
          createdBy: owner._id,
        });
      }
    }

    // One company with an expired plan, to demo the billing-only state.
    const expired = await Company.create({
      name: 'Expired Demo LLP',
      email: 'owner@expired.test',
      status: COMPANY_STATUS.ACTIVE,
      subscriptionStatus: 'expired',
      planExpiresAt: new Date(Date.now() - 5 * 86_400_000),
      planId: plans.Starter._id,
      ...computeEntitlements(plans.Starter),
    });
    const expiredOwner = await User.create({
      name: 'Expired Owner',
      email: 'owner@expired.test',
      password: DEMO_PASSWORD,
      role: ROLES.COMPANY,
      isOwner: true,
      emailVerified: true,
      companyId: expired._id,
    });
    expired.ownerId = expiredOwner._id;
    await expired.save();

    await seedBilling(plans);
    logger.info('Seed complete');
    return { admin };
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  connectDB(env.MONGO_URI)
    .then(() => seed())
    .then(async () => {
      console.log(`
Seeded demo data:
  Admin     ${process.env.SEED_ADMIN_EMAIL || 'admin@capms.local'} / ${process.env.SEED_ADMIN_PASSWORD || 'Admin@12345'}
  Staff     meera@capms.local / ${DEMO_PASSWORD}   (Support Executive, limited admin)
  Company   owner@sharma-ca.test / ${DEMO_PASSWORD}
  Company   owner@iyerpatel.test / ${DEMO_PASSWORD}
  Employee  priya@sharma-ca.test / ${DEMO_PASSWORD}  (Manager)
  Employee  arjun@sharma-ca.test / ${DEMO_PASSWORD}  (Article Assistant)
  Expired   owner@expired.test / ${DEMO_PASSWORD}   (billing-only access)
`);
      await disconnectDB();
    })
    .catch(async (err) => {
      console.error(err);
      await mongoose.disconnect();
      process.exit(1);
    });
}
