import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { useNativeMultipart } from '@/test/native-multipart';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  guardianUser,
  managementUser,
  mockCatalogs,
  mockProfile,
  trackRequests,
} from './test-fixtures';

useNativeMultipart();

const PATH = `/atletas/${ATHLETE_ID}`;
const PHOTO_PATH = `/api/athletes/${ATHLETE_ID}/photo`;

beforeEach(() => {
  mockSession(guardianUser);
  mockCatalogs();
  mockProfile();
  fakeBrowserImage({ width: 4000, height: 3000 });
});

afterEach(() => {
  // Not `vi.unstubAllGlobals()`: that would also undo `useNativeMultipart` for the next test.
  Reflect.deleteProperty(globalThis, 'createImageBitmap');
  vi.restoreAllMocks();
});

/**
 * jsdom has no image decoder and no canvas, so the browser functions the resize uses are faked:
 * `createImageBitmap` answers a picture of the given size, and the canvas "encodes" `bytes` bytes
 * (a type other than JPEG becomes PNG when `webp` is false, as Safari does).
 */
function fakeBrowserImage({
  width,
  height,
  bytes = 40_000,
  webp = true,
  unreadable = false,
}: {
  width: number;
  height: number;
  bytes?: number;
  webp?: boolean;
  unreadable?: boolean;
}) {
  const canvases: { width: number; height: number; type: string }[] = [];
  const bitmapOptions: unknown[] = [];
  Object.assign(globalThis, {
    createImageBitmap: (_file: Blob, options?: unknown) => {
      bitmapOptions.push(options);
      return unreadable
        ? Promise.reject(new DOMException('The source image could not be decoded.'))
        : Promise.resolve({ width, height, close: () => undefined });
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ fillRect: () => undefined, drawImage: () => undefined }) as never,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string,
  ) {
    canvases.push({ width: this.width, height: this.height, type: type ?? '' });
    const answered = type === 'image/webp' && !webp ? 'image/png' : (type ?? 'image/png');
    callback(new Blob([new Uint8Array(bytes)], { type: answered }));
  });
  return { canvases, bitmapOptions };
}

/** Records the multipart upload; answers `answer`. */
function mockUpload(answer: () => Response = () => new HttpResponse(null, { status: 204 })) {
  const uploads: { contentType: string | null; file: File | null; field: string[] }[] = [];
  server.use(
    http.put(`*${PHOTO_PATH}`, async ({ request }) => {
      const form = await request.formData();
      const file = form.get('photo');
      uploads.push({
        contentType: request.headers.get('content-type'),
        file: file instanceof File ? file : null,
        field: [...form.keys()],
      });
      return answer();
    }),
  );
  return uploads;
}

function picture(name = 'foto.jpg', type = 'image/jpeg', size = 1200) {
  const file = new File([new Uint8Array(size)], name, { type });
  return file;
}

describe('Athlete photo', () => {
  it('shows the photo from the photo route, with a text alternative', async () => {
    renderRoutes(PATH);
    const img = await screen.findByRole('img', { name: 'Foto de Maria Souza' });
    expect(img.getAttribute('src')).toContain(PHOTO_PATH);
  });

  it('falls back to the initials when the athlete has no photo (404 photo_not_found)', async () => {
    renderRoutes(PATH);
    const img = await screen.findByRole('img', { name: 'Foto de Maria Souza' });
    fireEvent.error(img);

    expect(screen.queryByRole('img', { name: 'Foto de Maria Souza' })).not.toBeInTheDocument();
    expect(screen.getByText('MS')).toBeInTheDocument();
  });

  it('offers the camera on mobile: the input accepts any image', async () => {
    renderRoutes(PATH);
    const input = await screen.findByLabelText('Alterar foto');
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', 'image/*');
  });

  it('sends the picture as multipart (field "photo") and shows the new one', async () => {
    const user = userEvent.setup();
    const uploads = mockUpload();
    renderRoutes(PATH);
    const before = (await screen.findByRole('img', { name: 'Foto de Maria Souza' })).getAttribute(
      'src',
    );

    await user.upload(await screen.findByLabelText('Alterar foto'), picture());

    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(uploads[0]?.contentType).toMatch(/^multipart\/form-data/);
    expect(uploads[0]?.field).toEqual(['photo']);
    expect(uploads[0]?.file?.name).toBe('foto.webp');
    expect(await inToasts().findByText('Foto atualizada.')).toBeVisible();
    const after = screen.getByRole('img', { name: 'Foto de Maria Souza' }).getAttribute('src');
    expect(after).not.toBe(before);
  });

  it('uploads the scaled picture, not the original: longest side 1024 px, a small WEBP file', async () => {
    const user = userEvent.setup();
    const uploads = mockUpload();
    const { canvases, bitmapOptions } = fakeBrowserImage({
      width: 4000,
      height: 3000,
      bytes: 40_000,
    });
    renderRoutes(PATH);

    await user.upload(
      await screen.findByLabelText('Alterar foto'),
      picture('camera.jpg', 'image/jpeg', 4_000_000),
    );

    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(canvases[0]).toEqual({ width: 1024, height: 768, type: 'image/webp' });
    expect(uploads[0]?.file?.type).toBe('image/webp');
    expect(uploads[0]?.file?.name).toBe('camera.webp');
    expect(uploads[0]?.file?.size).toBe(40_000);
    // The camera orientation (EXIF) is applied while decoding, so the stored photo is upright.
    expect(bitmapOptions[0]).toEqual({ imageOrientation: 'from-image' });
  });

  it('does not enlarge a small picture', async () => {
    const user = userEvent.setup();
    const uploads = mockUpload();
    const { canvases } = fakeBrowserImage({ width: 600, height: 800 });
    renderRoutes(PATH);

    await user.upload(await screen.findByLabelText('Alterar foto'), picture());

    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(canvases[0]).toMatchObject({ width: 600, height: 800 });
  });

  it('sends JPEG when the browser cannot encode WEBP', async () => {
    const user = userEvent.setup();
    const uploads = mockUpload();
    fakeBrowserImage({ width: 4000, height: 3000, webp: false });
    renderRoutes(PATH);

    await user.upload(
      await screen.findByLabelText('Alterar foto'),
      picture('camera.png', 'image/png'),
    );

    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(uploads[0]?.file?.type).toBe('image/jpeg');
    expect(uploads[0]?.file?.name).toBe('camera.jpg');
  });

  it('does not upload when the browser cannot read the image: it says so in pt-BR', async () => {
    const user = userEvent.setup();
    const uploads = mockUpload();
    fakeBrowserImage({ width: 1, height: 1, unreadable: true });
    renderRoutes(PATH);

    await user.upload(await screen.findByLabelText('Alterar foto'), picture('quebrada.jpg'));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível ler a imagem. Escolha outra foto.',
    );
    expect(uploads).toHaveLength(0);
    expect(screen.getByLabelText('Alterar foto')).toBeEnabled();
  });

  it('shows the file_too_large message from the API', async () => {
    const user = userEvent.setup();
    mockUpload(() =>
      HttpResponse.json(errorBody('file_too_large', 'A foto passa de 5 MB.'), { status: 400 }),
    );
    renderRoutes(PATH);

    await user.upload(await screen.findByLabelText('Alterar foto'), picture());

    expect(await inToasts().findByRole('alert')).toHaveTextContent('A foto passa de 5 MB.');
  });

  it('uploads a 6 MB original that shrinks to a small file', async () => {
    const user = userEvent.setup();
    const uploads = mockUpload();
    fakeBrowserImage({ width: 4000, height: 3000, bytes: 300_000 });
    renderRoutes(PATH);

    await user.upload(
      await screen.findByLabelText('Alterar foto'),
      picture('camera.jpg', 'image/jpeg', 6 * 1024 * 1024),
    );

    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(uploads[0]?.file?.size).toBe(300_000);
    expect(inToasts().queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not send a picture that is still over 5 MB after the shrink: it says so in pt-BR', async () => {
    const user = userEvent.setup();
    const uploads = mockUpload();
    fakeBrowserImage({ width: 4000, height: 3000, bytes: 5 * 1024 * 1024 + 1 });
    renderRoutes(PATH);

    await user.upload(
      await screen.findByLabelText('Alterar foto'),
      picture('grande.jpg', 'image/jpeg', 6 * 1024 * 1024),
    );

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'A foto passa de 5 MB. Escolha uma imagem menor.',
    );
    expect(uploads).toHaveLength(0);
    expect(screen.getByLabelText('Alterar foto')).toBeEnabled();
  });

  it('keeps the unreadable-image error for an original over 5 MB', async () => {
    const user = userEvent.setup();
    const uploads = mockUpload();
    fakeBrowserImage({ width: 1, height: 1, unreadable: true });
    renderRoutes(PATH);

    await user.upload(
      await screen.findByLabelText('Alterar foto'),
      picture('quebrada.jpg', 'image/jpeg', 6 * 1024 * 1024),
    );

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível ler a imagem. Escolha outra foto.',
    );
    expect(uploads).toHaveLength(0);
  });

  it.each(['file_type_not_allowed', 'invalid_photo'])(
    'shows the %s message from the API',
    async (code) => {
      const user = userEvent.setup();
      mockUpload(() =>
        HttpResponse.json(errorBody(code, 'Envie uma foto em JPEG, PNG ou WEBP.'), {
          status: 400,
        }),
      );
      renderRoutes(PATH);

      await user.upload(
        await screen.findByLabelText('Alterar foto'),
        picture('a.gif', 'image/gif'),
      );

      expect(await inToasts().findByRole('alert')).toHaveTextContent(
        'Envie uma foto em JPEG, PNG ou WEBP.',
      );
    },
  );

  it('shows the 429 message and lets the person try again', async () => {
    const user = userEvent.setup();
    mockUpload(() =>
      HttpResponse.json(errorBody('rate_limited', 'Muitos envios agora. Tente em instantes.'), {
        status: 429,
      }),
    );
    renderRoutes(PATH);

    await user.upload(await screen.findByLabelText('Alterar foto'), picture());

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Muitos envios agora. Tente em instantes.',
    );
    expect(screen.getByLabelText('Alterar foto')).toBeEnabled();
  });

  it('shows a generic message for an unexpected error', async () => {
    const user = userEvent.setup();
    mockUpload(() => HttpResponse.json(errorBody('internal', 'boom'), { status: 500 }));
    renderRoutes(PATH);

    await user.upload(await screen.findByLabelText('Alterar foto'), picture());

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível enviar a foto. Tente novamente.',
    );
  });

  it.each([
    ['management', managementUser],
    ['an admin', adminUser],
  ])('is changeable by %s', async (_who, actor) => {
    mockSession(actor);
    renderRoutes(PATH);
    expect(await screen.findByLabelText('Alterar foto')).toBeInTheDocument();
  });

  it('does not request the photo or offer the upload to someone who may not read the athlete', async () => {
    mockSession(coachUser);
    const tracked = trackRequests();
    renderRoutes(PATH);

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
    tracked.stop();
    expect(screen.queryByLabelText('Alterar foto')).not.toBeInTheDocument();
    expect(tracked.urls).not.toContain(PHOTO_PATH);
  });
});
