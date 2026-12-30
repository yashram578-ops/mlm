import type { IconName } from '@/components/Icon/Icon.tsx';
import type { Permission } from '@/server/permissions.ts';
import type { WorkKey } from '../work/types.ts';

export type MenuItem = {
  name: string; icon: IconName;
  /** Who sees it. "super" is only for the super admin. */
  access: Permission | 'super';
  /** The address, as soon as the page is made. */
  href?: string;
  /** The work that waits in this page. Its number is shown beside the name, and until the page is made a tap opens the list. */
  work?: WorkKey[];
};
export type MenuGroup = { name: string; icon: IconName; items: MenuItem[] };

/** The whole menu. A new page only needs its "href" here. */
export const MENU: MenuGroup[] = [
  { name: 'Work', icon: 'bag', items: [
    { name: 'Dashboard', icon: 'home', access: 'dashboard:view', href: '/admin' },
    { name: 'Retail Orders', icon: 'bag', access: 'retail_orders:view', work: ['retailOrders'] },
    { name: 'Member Orders', icon: 'box', access: 'member_orders:view', work: ['memberOrders'] },
    { name: 'Returns and Refunds', icon: 'back', access: 'returns:view', work: ['returns', 'refunds'] },
    { name: 'KYC Approval', icon: 'idCard', access: 'kyc:view', work: ['kyc'] },
    { name: 'Payouts', icon: 'rupee', access: 'payouts:view', work: ['payoutsToCheck', 'payoutsToApprove'] },
    { name: 'Support', icon: 'chat', access: 'support:view', work: ['tickets'] },
  ] },
  { name: 'People', icon: 'people', items: [
    { name: 'MLM Members', icon: 'people', access: 'members:view', work: ['nanoCards'] },
    { name: 'Retail Customers', icon: 'person', access: 'retail_customers:view' },
  ] },
  { name: 'Shop', icon: 'jar', items: [
    { name: 'Products', icon: 'jar', access: 'products:view', work: ['lowStock'] },
    { name: 'Categories and Brands', icon: 'tag', access: 'products:view' },
    { name: 'Invoices', icon: 'bill', access: 'invoices:view' },
    { name: 'Payment and Delivery', icon: 'truck', access: 'payment_settings:view' },
  ] },
  { name: 'Website', icon: 'page', items: [
    { name: 'Pages', icon: 'page', access: 'cms:view' },
    { name: 'Banners', icon: 'photo', access: 'cms:view' },
    { name: 'News', icon: 'news', access: 'cms:view' },
    { name: 'Blog', icon: 'pen', access: 'cms:view' },
    { name: 'Newsletters', icon: 'letter', access: 'cms:view' },
    { name: 'Gallery', icon: 'grid', access: 'cms:view' },
    { name: 'FAQs', icon: 'question', access: 'cms:view' },
    { name: 'Reviews', icon: 'star', access: 'cms:view', work: ['reviews'] },
    { name: 'Company Details', icon: 'phone', access: 'cms:view' },
    { name: 'Message to All', icon: 'send', access: 'super' },
    { name: 'Message Words', icon: 'lines', access: 'cms:view' },
    { name: 'Sent SMS and Email', icon: 'sent', access: 'cms:view' },
  ] },
  { name: 'Control', icon: 'control', items: [
    { name: 'Reports', icon: 'chart', access: 'reports:view' },
    { name: 'Income Settings', icon: 'control', access: 'settings:view' },
    { name: 'Admins and Roles', icon: 'key', access: 'admins:view' },
    { name: 'Activity Log', icon: 'clock', access: 'audit:view' },
  ] },
];
