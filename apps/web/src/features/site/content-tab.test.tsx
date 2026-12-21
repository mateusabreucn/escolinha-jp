import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { imageFile, managementUser, mockSiteApi } from './test-helpers';

useNativeMultipart();

describe('/site, aba Textos e fotos', () => {
  it('loads hero, Quem somos, Onde estamos and read-only foundation data with link to Configurações', async () => {
    mockSession(managementUser);
    mockSiteApi();
    renderRoutes('/site?aba=textos');

    expect(await screen.findByLabelText('Título principal')).toHaveValue(
      'Atletismo para transformar vidas',
    );
    expect(screen.getByLabelText('Subtítulo')).toHaveValue(
      'Formação esportiva e cidadania em Rio Verde-GO.',
    );
    expect(screen.getByRole('img', { name: 'Pré-visualização da foto principal' })).toBeVisible();
    expect(screen.getAllByText('Trocar foto')).toHaveLength(2);

    expect(screen.getByLabelText('Texto de Quem somos')).toHaveValue(
      'Somos uma **fundação social** dedicada ao atletismo.',
    );
    const preview = screen.getByRole('region', { name: 'Pré-visualização' });
    expect(within(preview).getByText('fundação social').tagName).toBe('STRONG');
    expect(
      screen.getByRole('img', { name: 'Pré-visualização da foto de Quem somos' }),
    ).toBeVisible();

    expect(screen.getByLabelText('Valor do número 1')).toHaveValue('17');
    expect(screen.getByLabelText('Descrição do número 1')).toHaveValue('anos de atuação');
    expect(screen.getByLabelText('Valor do número 2')).toHaveValue('200+');
    expect(screen.getByLabelText('Descrição do número 2')).toHaveValue('atletas atendidos');

    expect(screen.getByLabelText('Instagram')).toHaveValue(
      'https://www.instagram.com/escolinhajp/',
    );
    expect(screen.getByLabelText('WhatsApp')).toHaveValue('5564992737883');
    expect(screen.getByLabelText('Horário de atendimento')).toHaveValue('Seg a Sex, 14h às 18h');
    expect(screen.getByLabelText('Como chegar')).toHaveValue(
      'Entrada pelo portão principal da pista.',
    );
    expect(screen.getByLabelText('Link do mapa')).toHaveValue(
      'https://maps.google.com/?q=Rio+Verde+GO',
    );

    const foundationSection = screen.getByRole('region', { name: 'Dados da fundação' });
    expect(
      within(foundationSection).getByText('Escolinha de Atletismo e Fundação Social JP'),
    ).toBeVisible();
    expect(
      within(foundationSection).getByText('Rua 24, nº 636, Bairro Martins, Rio Verde - GO'),
    ).toBeVisible();
    expect(within(foundationSection).getByText('(64) 99273-7883')).toBeVisible();
    expect(within(foundationSection).getByText('escolinhadeatletismojp@gmail.com')).toBeVisible();
    expect(within(foundationSection).getByRole('link', { name: /Configurações/i })).toHaveAttribute(
      'href',
      '/configuracoes/fundacao',
    );
  });

  it('shows a loading note, then an empty state when no texts, photos or numbers are filled', async () => {
    mockSession(managementUser);
    mockSiteApi({
      settings: {
        heroHeadline: null,
        heroSubline: null,
        heroImageFileId: null,
        heroImageUrl: null,
        aboutText: null,
        aboutImageFileId: null,
        aboutImageUrl: null,
        aboutNumbers: [],
        instagramUrl: null,
        whatsapp: null,
        openingHours: null,
        directionsNote: null,
        mapUrl: null,
      },
    });
    renderRoutes('/site?aba=textos');
    expect(await screen.findByText('Carregando…')).toBeVisible();
    expect(await screen.findByLabelText('Título principal')).toHaveValue('');
    expect(screen.getByText('Nenhum número cadastrado.')).toBeVisible();
    expect(screen.getAllByText('Escolher foto')).toHaveLength(2);
    expect(
      screen.getByText('A pré-visualização aparece aqui enquanto você escreve.'),
    ).toBeVisible();
  });

  it('shows an error state with "Tentar novamente" when loading fails', async () => {
    mockSession(managementUser);
    mockSiteApi();
    server.use(
      http.get(
        '*/api/site/settings',
        () => HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
        { once: true },
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site?aba=textos');
    expect(
      await screen.findByText('Não foi possível carregar os textos e as fotos.'),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByLabelText('Título principal')).toHaveValue(
      'Atletismo para transformar vidas',
    );
  });

  it('shows the sampleContent notice when true and hides it after the first save', async () => {
    mockSession(managementUser);
    mockSiteApi({ settings: { sampleContent: true } });
    const user = userEvent.setup();
    renderRoutes('/site?aba=textos');

    const noticeText = 'Este conteúdo é de exemplo. Edite os textos e as fotos antes de publicar.';
    expect(await screen.findByText(noticeText)).toBeVisible();

    const headline = screen.getByLabelText('Título principal');
    await user.clear(headline);
    await user.type(headline, 'Novo título real');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByText(noticeText)).not.toBeInTheDocument();
    });
  });

  it('edits texts, uploads hero and about photos, manages up to 4 numbers, and saves', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ settings: { aboutNumbers: [] } });
    const user = userEvent.setup();
    renderRoutes('/site?aba=textos');

    const headline = await screen.findByLabelText('Título principal');
    await user.clear(headline);
    await user.type(headline, 'Corrida e formação');

    const aboutText = screen.getByLabelText('Texto de Quem somos');
    await user.clear(aboutText);
    await user.type(aboutText, 'Texto com *itálico*');
    const preview = screen.getByRole('region', { name: 'Pré-visualização' });
    expect(within(preview).getByText('itálico').tagName).toBe('EM');

    // Upload hero and about photos.
    const heroSection = screen.getByRole('group', { name: 'Topo' });
    await user.upload(within(heroSection).getByLabelText('Trocar foto'), imageFile('hero.png'));
    const aboutSection = screen.getByRole('group', { name: 'Quem somos' });
    await user.upload(within(aboutSection).getByLabelText('Trocar foto'), imageFile('about.png'));

    // Add 4 numbers; 5th cannot be added.
    const addButton = screen.getByRole('button', { name: 'Adicionar número' });
    for (let i = 1; i <= 4; i += 1) {
      await user.click(addButton);
      await user.type(screen.getByLabelText(`Valor do número ${i}`), `${i}0`);
      await user.type(screen.getByLabelText(`Descrição do número ${i}`), `item ${i}`);
    }
    expect(addButton).toBeDisabled();

    // Remove the 4th number so 3 remain.
    await user.click(screen.getByRole('button', { name: 'Remover número 4' }));
    expect(addButton).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await inToasts().findByText('Salvo.')).toBeVisible();

    expect(api.bodies['POST /site/images']).toEqual([{ purpose: 'hero' }, { purpose: 'about' }]);
    expect(api.bodies['PATCH /site/settings']?.[0]).toMatchObject({
      heroHeadline: 'Corrida e formação',
      aboutText: 'Texto com *itálico*',
      aboutNumbers: [
        { value: '10', label: 'item 1' },
        { value: '20', label: 'item 2' },
        { value: '30', label: 'item 3' },
      ],
    });
  });

  it('shows length counters and enforces length limits on inputs', async () => {
    mockSession(managementUser);
    mockSiteApi({
      settings: {
        heroHeadline: '',
        heroSubline: '',
        aboutText: '',
        openingHours: '',
        directionsNote: '',
        aboutNumbers: [{ value: '', label: '' }],
      },
    });
    const user = userEvent.setup();
    renderRoutes('/site?aba=textos');

    const headline = await screen.findByLabelText('Título principal');
    expect(headline).toHaveAttribute('maxLength', '80');
    expect(screen.getByText('0 / 80')).toBeVisible();

    await user.type(headline, 'a'.repeat(90));
    expect(headline).toHaveValue('a'.repeat(80));
    expect(screen.getByText('80 / 80')).toBeVisible();

    expect(screen.getByLabelText('Subtítulo')).toHaveAttribute('maxLength', '160');
    expect(screen.getByLabelText('Texto de Quem somos')).toHaveAttribute('maxLength', '2000');
    expect(screen.getByLabelText('Valor do número 1')).toHaveAttribute('maxLength', '30');
    expect(screen.getByLabelText('Descrição do número 1')).toHaveAttribute('maxLength', '60');
    expect(screen.getByLabelText('Horário de atendimento')).toHaveAttribute('maxLength', '160');
    expect(screen.getByLabelText('Como chegar')).toHaveAttribute('maxLength', '240');
  });

  it('keeps the edited form when save fails and shows pt-BR server errors next to the field', async () => {
    mockSession(managementUser);
    mockSiteApi();
    server.use(
      http.patch(
        '*/api/site/settings',
        () =>
          HttpResponse.json(errorBody('invalid_url', 'Bad URL from server'), {
            status: 400,
          }),
        { once: true },
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site?aba=textos');

    const headline = await screen.findByLabelText('Título principal');
    await user.clear(headline);
    await user.type(headline, 'Texto preservado');

    const instagram = screen.getByLabelText('Instagram');
    await user.clear(instagram);
    await user.type(instagram, 'https://instagram.com/escolinhajp');

    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(
      await screen.findByText(
        'Informe um link que comece com https:// e tenha até 500 caracteres.',
      ),
    ).toBeVisible();
    // Form state is preserved after failure.
    expect(headline).toHaveValue('Texto preservado');
    expect(instagram).toHaveValue('https://instagram.com/escolinhajp');
  });

  it('says in a toast that the save failed when no field is to blame', async () => {
    mockSession(managementUser);
    mockSiteApi();
    server.use(
      http.patch('*/api/site/settings', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site?aba=textos');

    const headline = await screen.findByLabelText('Título principal');
    await user.clear(headline);
    await user.type(headline, 'Texto preservado');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível salvar os textos e as fotos. Tente novamente.',
    );
    expect(headline).toHaveValue('Texto preservado');
  });

  it('validates non-https links, invalid WhatsApp and incomplete numbers in pt-BR next to each field', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ settings: { aboutNumbers: [] } });
    const user = userEvent.setup();
    renderRoutes('/site?aba=textos');

    const instagram = await screen.findByLabelText('Instagram');
    await user.clear(instagram);
    await user.type(instagram, 'http://instagram.com/escolinhajp');

    const whatsapp = screen.getByLabelText('WhatsApp');
    await user.clear(whatsapp);
    await user.type(whatsapp, 'abc');

    const mapUrl = screen.getByLabelText('Link do mapa');
    await user.clear(mapUrl);
    await user.type(mapUrl, 'ftp://maps.example.org');

    await user.click(screen.getByRole('button', { name: 'Adicionar número' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(instagram).toHaveAttribute('aria-invalid', 'true');
    expect(whatsapp).toHaveAttribute('aria-invalid', 'true');
    expect(mapUrl).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Use só números, com DDD.')).toBeVisible();
    expect(screen.getByText('Informe o valor.')).toBeVisible();
    expect(screen.getByText('Informe a descrição.')).toBeVisible();
    expect(api.bodies['PATCH /site/settings']).toBeUndefined();
  });

  it('warns before leaving with unsaved changes on beforeunload and tab switch', async () => {
    mockSession(managementUser);
    mockSiteApi();
    const user = userEvent.setup();
    renderRoutes('/site?aba=textos');

    const headline = await screen.findByLabelText('Título principal');
    await user.type(headline, ' alterado');

    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    // Trying to switch tab triggers the confirmation dialog.
    await user.click(screen.getByRole('tab', { name: 'Seções' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Sair sem salvar?' });
    expect(dialog).toBeVisible();

    // Staying keeps the edited text.
    await user.click(within(dialog).getByRole('button', { name: 'Continuar editando' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(headline).toHaveValue('Atletismo para transformar vidas alterado');

    // Confirming leaves to the other tab.
    await user.click(screen.getByRole('tab', { name: 'Seções' }));
    const dialog2 = await screen.findByRole('alertdialog', { name: 'Sair sem salvar?' });
    await user.click(within(dialog2).getByRole('button', { name: 'Sair sem salvar' }));
    expect(await screen.findByRole('tabpanel', { name: 'Seções' })).toBeVisible();
  });
});
