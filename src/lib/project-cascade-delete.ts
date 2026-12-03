import { buildProjectWorkspaceData } from './project-workspace';
import { useDocumentsStore } from '../store/documents-store';
import { useFinanceStore } from '../store/finance-store';
import { useProjectsStore } from '../store/projects-store';
import { useSiteContentStore } from '../store/site-content-store';
import type { PaymentSchemeConfig } from '../types/cms';
import type {
  ArtisanAgreementDocument,
  CooperationAgreementDocument,
  DeliveryOrderDocument,
  HandoverCertificateDocument,
  QuotationDocument,
  WorkOrderDocument,
} from '../types/documents';
import type { FinanceTransaction, ProjectInvoice, WorkshopProject } from '../types/finance';

export interface ProjectDeletionTargets {
  projectId: string;
  quotationIds: string[];
  agreementIds: string[];
  workOrderIds: string[];
  deliveryOrderIds: string[];
  handoverCertificateIds: string[];
  artisanAgreementIds: string[];
  invoiceIds: string[];
  transactionIds: string[];
  productCount: number;
  documentCount: number;
  financeCount: number;
}

export interface ProjectCascadeDeleteInputs {
  project: WorkshopProject;
  quotations: readonly QuotationDocument[];
  agreements: readonly CooperationAgreementDocument[];
  workOrders: readonly WorkOrderDocument[];
  deliveryOrders: readonly DeliveryOrderDocument[];
  handoverCertificates: readonly HandoverCertificateDocument[];
  artisanAgreements: readonly ArtisanAgreementDocument[];
  invoices: readonly ProjectInvoice[];
  transactions: readonly FinanceTransaction[];
  paymentScheme?: PaymentSchemeConfig;
}

function collectUniqueIds<T extends { id: string }>(
  primary: readonly T[],
  byProjectId: readonly T[]
): string[] {
  const seen = new Set<string>();
  for (const item of primary) {
    if (item.id) seen.add(item.id);
  }
  for (const item of byProjectId) {
    if (item.id) seen.add(item.id);
  }
  return Array.from(seen);
}

export function collectProjectDeletionTargets(
  inputs: ProjectCascadeDeleteInputs
): ProjectDeletionTargets {
  const {
    project,
    quotations,
    agreements,
    workOrders,
    deliveryOrders,
    handoverCertificates,
    artisanAgreements,
    invoices,
    transactions,
    paymentScheme,
  } = inputs;

  const workspace = buildProjectWorkspaceData(project, {
    quotations,
    agreements,
    workOrders,
    deliveryOrders,
    handoverCertificates,
    invoices,
    transactions,
    paymentScheme,
  });

  const quotationIds = collectUniqueIds(
    workspace.quotations,
    quotations.filter((item) => item.projectId === project.id)
  );
  const agreementIds = collectUniqueIds(
    workspace.agreements,
    agreements.filter((item) => item.projectId === project.id)
  );
  const workOrderIds = collectUniqueIds(
    workspace.workOrders,
    workOrders.filter((item) => item.projectId === project.id)
  );
  const deliveryOrderIds = collectUniqueIds(
    workspace.deliveryOrders,
    deliveryOrders.filter((item) => item.projectId === project.id)
  );
  const handoverCertificateIds = collectUniqueIds(
    workspace.handoverCertificates,
    handoverCertificates.filter((item) => item.projectId === project.id)
  );
  const artisanAgreementIds = Array.from(
    new Set(
      artisanAgreements
        .filter((item) => item.projectId === project.id)
        .map((item) => item.id)
        .filter(Boolean)
    )
  );
  const invoiceIds = collectUniqueIds(
    workspace.invoices,
    invoices.filter((item) => item.projectId === project.id)
  );
  const transactionIds = collectUniqueIds(
    workspace.transactions,
    transactions.filter((item) => item.projectId === project.id)
  );

  const productCount = project.daftarProduk?.length ?? 0;
  const documentCount =
    quotationIds.length +
    agreementIds.length +
    workOrderIds.length +
    deliveryOrderIds.length +
    handoverCertificateIds.length +
    artisanAgreementIds.length +
    invoiceIds.length;
  const financeCount = invoiceIds.length + transactionIds.length;

  return {
    projectId: project.id,
    quotationIds,
    agreementIds,
    workOrderIds,
    deliveryOrderIds,
    handoverCertificateIds,
    artisanAgreementIds,
    invoiceIds,
    transactionIds,
    productCount,
    documentCount,
    financeCount,
  };
}

export function deleteProjectComprehensively(
  projectId: string
): ProjectDeletionTargets | null {
  const projectsState = useProjectsStore.getState();
  const project = projectsState.projects.find((item) => item.id === projectId);
  if (!project) return null;

  const docsState = useDocumentsStore.getState();
  const financeState = useFinanceStore.getState();
  const paymentScheme = useSiteContentStore.getState().paymentScheme;

  const targets = collectProjectDeletionTargets({
    project,
    quotations: docsState.quotations,
    agreements: docsState.agreements,
    workOrders: docsState.workOrders,
    deliveryOrders: docsState.deliveryOrders,
    handoverCertificates: docsState.handoverCertificates,
    artisanAgreements: docsState.artisanAgreements,
    invoices: financeState.invoices,
    transactions: financeState.transactions,
    paymentScheme,
  });

  docsState.deleteDocumentsByIds({
    quotationIds: targets.quotationIds,
    agreementIds: targets.agreementIds,
    workOrderIds: targets.workOrderIds,
    deliveryOrderIds: targets.deliveryOrderIds,
    handoverCertificateIds: targets.handoverCertificateIds,
    artisanAgreementIds: targets.artisanAgreementIds,
  });

  financeState.deleteFinanceRecordsByIds({
    invoiceIds: targets.invoiceIds,
    transactionIds: targets.transactionIds,
  });

  projectsState.deleteProject(project.id);

  return targets;
}
