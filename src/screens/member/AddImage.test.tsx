// @vitest-environment jsdom
// Tests de rendu de l'ajout de document (cahier §8.8, §14) avec repo INJECTE.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../../i18n/I18nProvider';
import { RepositoryProvider } from '../../data/RepositoryProvider';
import { AddImage } from './AddImage';
import type { AttachmentRepository, AddImageInput } from '../../data/attachments';

function renderAddImage(addImage: AttachmentRepository['addImage']) {
  const attachments = { async listAttachments() { return []; }, addImage } as unknown as AttachmentRepository;
  return render(
    <I18nProvider>
      <RepositoryProvider attachments={attachments}>
        <MemoryRouter initialEntries={['/bases/b1/patients/p1/images/new']}>
          <Routes>
            <Route path="/bases/:id/patients/:patientId/images/new" element={<AddImage />} />
            <Route path="/bases/:id/patients/:patientId" element={<div>DETAIL PAGE</div>} />
          </Routes>
        </MemoryRouter>
      </RepositoryProvider>
    </I18nProvider>,
  );
}

const fileInput = () => screen.getByLabelText(/fichier/i);
const labelInput = () => screen.getByLabelText(/libellé du document/i);

describe('AddImage (documents)', () => {
  test('refuse un format non autorise (ex: .txt)', async () => {
    const addImage = vi.fn(async (_i: AddImageInput) => ({ id: 'a1' }));
    renderAddImage(addImage);
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'note.txt', { type: 'text/plain' })] } });
    expect(await screen.findByText(/format non autoris/i)).toBeInTheDocument();
    expect(addImage).not.toHaveBeenCalled();
  });

  test('refuse un fichier Office (images et PDF uniquement sur la fiche patient)', async () => {
    const addImage = vi.fn(async (_i: AddImageInput) => ({ id: 'a1' }));
    renderAddImage(addImage);
    expect(fileInput()).toHaveAttribute('accept', '.jpg,.jpeg,.png,.webp,.pdf');
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'lettre.docx', { type: '' })] } });
    expect(await screen.findByText(/PDF uniquement/i)).toBeInTheDocument();
    expect(addImage).not.toHaveBeenCalled();
  });

  test('L40 : refuse une image demesuree sans la decoder pour l apercu', async () => {
    const addImage = vi.fn(async (_i: AddImageInput) => ({ id: 'a1' }));
    const createObjectURL = vi.fn(() => 'blob:apercu');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    renderAddImage(addImage);
    const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
    const header = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), 0x49, 0x48, 0x44, 0x52,
      ...be32(25_000), ...be32(25_000), 8, 6, 0, 0, 0,
    ]);
    fireEvent.change(fileInput(), { target: { files: [new File([header], 'scan.png', { type: 'image/png' })] } });
    expect(await screen.findByText(/image trop grande/i)).toBeInTheDocument();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Envoyer le document' })).toBeDisabled();
  });

  test('le libelle ET la deidentification sont obligatoires', async () => {
    const addImage = vi.fn(async (_i: AddImageInput) => ({ id: 'a1' }));
    renderAddImage(addImage);
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'scan.png', { type: 'image/png' })] } });

    const save = screen.getByRole('button', { name: 'Envoyer le document' });
    expect(save).toBeDisabled(); // ni libelle ni deidentification
    await userEvent.click(screen.getByRole('checkbox'));
    expect(save).toBeDisabled(); // toujours pas de libelle
    fireEvent.change(labelInput(), { target: { value: 'IRM cerebrale' } });
    expect(save).toBeEnabled();
  });

  test('accepte un PDF avec libelle (document, envoye tel quel)', async () => {
    const addImage = vi.fn(async (_i: AddImageInput) => ({ id: 'a1' }));
    renderAddImage(addImage);
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'cr.pdf', { type: 'application/pdf' })] } });
    expect(screen.queryByText(/format non autoris/i)).toBeNull();

    fireEvent.change(labelInput(), { target: { value: 'Compte-rendu operatoire' } });
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer le document' }));

    expect(await screen.findByText('DETAIL PAGE')).toBeInTheDocument();
    expect(addImage).toHaveBeenCalledTimes(1);
    expect(addImage.mock.calls[0][0]).toMatchObject({
      deidentificationConfirmed: true, label: 'Compte-rendu operatoire', patientId: 'p1', baseId: 'b1',
    });
  });
});
