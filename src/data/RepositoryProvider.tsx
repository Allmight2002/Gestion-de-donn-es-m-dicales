import { createContext, useContext, type ReactNode } from 'react';
import { templateRepository, type TemplateRepository } from './templates';
import { baseRepository, type BaseRepository } from './bases';
import { patientRepository, type PatientRepository } from './patients';
import { attachmentRepository, type AttachmentRepository } from './attachments';
import { cohortRepository, type CohortRepository } from './cohorts';
import { exportRepository, type ExportRepository } from './exports';
import { accessRepository, type AccessRepository } from './access';
import { curationRepository, type CurationRepository } from './curation';
import { adminRepository, type AdminRepository } from './admin';
import { auditRepository, type AuditRepository } from './audit';
import { groupRepository, type GroupRepository } from './groups';
import { terminologyRepository, type TerminologyRepository } from './terminology';
import { missionRepository, type MissionRepository } from './mission';
import { clientErrorRepository, type ClientErrorRepository } from './clientErrors';
import { workDraftRepository, type WorkDraftRepository } from './workDrafts';
import { formPreparationRepository, type FormPreparationRepository } from './formPreparations';
import { viewPreferenceRepository, type ViewPreferenceRepository } from './viewPreferences';
import { entryFormRepository, type EntryFormRepository } from './entryForms';
import { paperReadingRepository, type PaperReadingRepository } from './paperReading';

interface Repositories {
  templates: TemplateRepository;
  bases: BaseRepository;
  patients: PatientRepository;
  attachments: AttachmentRepository;
  cohorts: CohortRepository;
  exports: ExportRepository;
  access: AccessRepository;
  curation: CurationRepository;
  admin: AdminRepository;
  audit: AuditRepository;
  groups: GroupRepository;
  terminology: TerminologyRepository;
  missions: MissionRepository;
  clientErrors: ClientErrorRepository;
  workDrafts: WorkDraftRepository;
  formPreparations: FormPreparationRepository;
  viewPreferences: ViewPreferenceRepository;
  entryForms: EntryFormRepository;
  paperReading: PaperReadingRepository;
}

const RepositoryContext = createContext<Repositories>({
  templates: templateRepository,
  bases: baseRepository,
  patients: patientRepository,
  attachments: attachmentRepository,
  cohorts: cohortRepository,
  exports: exportRepository,
  access: accessRepository,
  curation: curationRepository,
  admin: adminRepository,
  audit: auditRepository,
  groups: groupRepository,
  terminology: terminologyRepository,
  missions: missionRepository,
  clientErrors: clientErrorRepository,
  workDrafts: workDraftRepository,
  formPreparations: formPreparationRepository,
  viewPreferences: viewPreferenceRepository,
  entryForms: entryFormRepository,
  paperReading: paperReadingRepository,
});

export function RepositoryProvider({
  children,
  templates = templateRepository,
  bases = baseRepository,
  patients = patientRepository,
  attachments = attachmentRepository,
  cohorts = cohortRepository,
  exports = exportRepository,
  access = accessRepository,
  curation = curationRepository,
  admin = adminRepository,
  audit = auditRepository,
  groups = groupRepository,
  terminology = terminologyRepository,
  missions = missionRepository,
  clientErrors = clientErrorRepository,
  workDrafts = workDraftRepository,
  formPreparations = formPreparationRepository,
  viewPreferences = viewPreferenceRepository,
  entryForms = entryFormRepository,
  paperReading = paperReadingRepository,
}: {
  children: ReactNode;
  templates?: TemplateRepository;
  bases?: BaseRepository;
  patients?: PatientRepository;
  attachments?: AttachmentRepository;
  cohorts?: CohortRepository;
  exports?: ExportRepository;
  access?: AccessRepository;
  curation?: CurationRepository;
  admin?: AdminRepository;
  audit?: AuditRepository;
  groups?: GroupRepository;
  terminology?: TerminologyRepository;
  missions?: MissionRepository;
  clientErrors?: ClientErrorRepository;
  workDrafts?: WorkDraftRepository;
  formPreparations?: FormPreparationRepository;
  viewPreferences?: ViewPreferenceRepository;
  entryForms?: EntryFormRepository;
  paperReading?: PaperReadingRepository;
}) {
  return (
    <RepositoryContext.Provider value={{ templates, bases, patients, attachments, cohorts, exports, access, curation, admin, audit, groups, terminology, missions, clientErrors, workDrafts, formPreparations, viewPreferences, entryForms, paperReading }}>
      {children}
    </RepositoryContext.Provider>
  );
}

export function useTemplateRepository(): TemplateRepository {
  return useContext(RepositoryContext).templates;
}

export function useTerminologyRepository(): TerminologyRepository {
  return useContext(RepositoryContext).terminology;
}

export function useBaseRepository(): BaseRepository {
  return useContext(RepositoryContext).bases;
}

export function usePatientRepository(): PatientRepository {
  return useContext(RepositoryContext).patients;
}

export function useAttachmentRepository(): AttachmentRepository {
  return useContext(RepositoryContext).attachments;
}

export function useCohortRepository(): CohortRepository {
  return useContext(RepositoryContext).cohorts;
}

export function useExportRepository(): ExportRepository {
  return useContext(RepositoryContext).exports;
}

export function useAccessRepository(): AccessRepository {
  return useContext(RepositoryContext).access;
}

export function useCurationRepository(): CurationRepository {
  return useContext(RepositoryContext).curation;
}

export function useAdminRepository(): AdminRepository {
  return useContext(RepositoryContext).admin;
}

export function useAuditRepository(): AuditRepository {
  return useContext(RepositoryContext).audit;
}

export function useGroupRepository(): GroupRepository {
  return useContext(RepositoryContext).groups;
}

export function useMissionRepository(): MissionRepository {
  return useContext(RepositoryContext).missions;
}

export function useClientErrorRepository(): ClientErrorRepository {
  return useContext(RepositoryContext).clientErrors;
}

export function useWorkDraftRepository(): WorkDraftRepository {
  return useContext(RepositoryContext).workDrafts;
}

export function useFormPreparationRepository(): FormPreparationRepository {
  return useContext(RepositoryContext).formPreparations;
}

export function useViewPreferenceRepository(): ViewPreferenceRepository {
  return useContext(RepositoryContext).viewPreferences;
}

export function useEntryFormRepository(): EntryFormRepository {
  return useContext(RepositoryContext).entryForms;
}

export function usePaperReadingRepository(): PaperReadingRepository {
  return useContext(RepositoryContext).paperReading;
}
