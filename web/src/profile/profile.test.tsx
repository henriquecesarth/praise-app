import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { useMemberDirectory } from '../components/scheduleHooks';
import { TeamsView } from '../components/TeamsView';
import { Avatar, AvatarMinistryContext, participantPhoto, photoVersions } from './Avatar';
import { clearAvatarCache, initialsOf, loadAvatarUrl } from './avatar-cache';
import { cropSquare, encodeCrop, PHOTO_MAX_BYTES } from './crop';
import { ProfileModal } from './ProfileModal';

let created = 0;
const revoke = vi.fn();

beforeEach(() => {
  created = 0;
  revoke.mockClear();
  URL.createObjectURL = vi.fn(() => `blob:photo-${++created}`);
  URL.revokeObjectURL = revoke;
});

afterEach(() => {
  clearAvatarCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });

describe('initials and crop', () => {
  it('uses first and last name, one letter for a single name', () => {
    expect(initialsOf('  ana de souza lima ')).toBe('AL');
    expect(initialsOf('Bruno')).toBe('B');
    expect(initialsOf('   ')).toBe('?');
  });

  it('keeps the square inside the picture whatever is asked', () => {
    expect(cropSquare(1000, 600, { zoom: 1, x: 0, y: 0 })).toEqual({ side: 600, left: 0, top: 0 });
    expect(cropSquare(1000, 600, { zoom: 2, x: 5000, y: 5000 })).toEqual({ side: 300, left: 700, top: 300 });
    expect(cropSquare(1000, 600, { zoom: 0.1, x: 500, y: 300 }).side).toBe(600);
    expect(cropSquare(1000, 600, { zoom: 99, x: 500, y: 300 }).side).toBe(150);
  });

  it('encodes a JPEG of at most 512 px and lowers the quality until it fits', async () => {
    const context = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: '' };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    const sizes: Array<[number, number]> = [];
    const qualities: unknown[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done, type, quality) {
      sizes.push([this.width, this.height]);
      qualities.push(quality);
      expect(type).toBe('image/jpeg');
      done(new Blob([new Uint8Array(qualities.length === 1 ? PHOTO_MAX_BYTES + 1 : 10)], { type }));
    });

    const blob = await encodeCrop({ width: 4000, height: 3000 } as ImageBitmap, { zoom: 1, x: 2000, y: 1500 });

    expect(blob.size).toBe(10);
    expect(sizes[0]).toEqual([512, 512]);
    expect(Number(qualities[1])).toBeLessThan(Number(qualities[0]));
  });
});

describe('photo cache', () => {
  it('asks once per key and forgets everything with the session', async () => {
    const fetchPhoto = vi.fn(async () => jpeg());
    expect(await loadAvatarUrl('a', fetchPhoto)).toBe('blob:photo-1');
    expect(await loadAvatarUrl('a', fetchPhoto)).toBe('blob:photo-1');
    expect(fetchPhoto).toHaveBeenCalledTimes(1);

    clearAvatarCache();
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:photo-1'));
    expect(await loadAvatarUrl('a', fetchPhoto)).toBe('blob:photo-2');
  });

  it('does not show a photo that arrives after the session ended', async () => {
    let answer: (blob: Blob) => void = () => {};
    const pending = loadAvatarUrl('late', () => new Promise<Blob>((resolve) => { answer = resolve; }));
    await Promise.resolve();
    clearAvatarCache();
    answer(jpeg());
    expect(await pending).toBeNull();
  });

  it('tries again after a failure', async () => {
    const fetchPhoto = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(jpeg());
    expect(await loadAvatarUrl('b', fetchPhoto)).toBeNull();
    expect(await loadAvatarUrl('b', fetchPhoto)).toBe('blob:photo-1');
  });
});

describe('Avatar', () => {
  it('shows initials without a photo and fetches only when there is one', async () => {
    const getMember = vi.spyOn(api, 'getMemberAvatar').mockResolvedValue(jpeg());
    const { container, rerender } = render(
      <AvatarMinistryContext.Provider value="m1">
        <Avatar name="Ana Lima" memberId="x" className="lv-avatar" />
      </AvatarMinistryContext.Provider>,
    );
    expect(container).toHaveTextContent('AL');
    expect(getMember).not.toHaveBeenCalled();

    rerender(
      <AvatarMinistryContext.Provider value="m1">
        <Avatar name="Ana Lima" memberId="x" version="v1" className="lv-avatar" />
      </AvatarMinistryContext.Provider>,
    );
    await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'blob:photo-1'));
    expect(getMember).toHaveBeenCalledWith('m1', 'x');
  });

  it('never asks for a member photo outside a ministry', async () => {
    const getMember = vi.spyOn(api, 'getMemberAvatar').mockResolvedValue(jpeg());
    render(<Avatar name="Ana" memberId="x" version="v1" probe className="lv-avatar" />);
    await Promise.resolve();
    expect(getMember).not.toHaveBeenCalled();
  });

  it('looks photos up by member id and user id', () => {
    const photos = photoVersions([{ id: 'm', userId: 'u', avatarVersion: 'v' }, { id: 'n' }]);
    expect([photos.get('m'), photos.get('u'), photos.get('n')]).toEqual(['v', 'v', undefined]);
  });
});

describe('profile API', () => {
  const answer = (status: number, body: unknown) =>
    new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it('targets only the session account and treats a missing photo as none', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(answer(200, { id: 'u', email: 'a@x.test', name: 'Novo' }))
      .mockResolvedValueOnce(answer(200, { avatar_version: 'v2' }))
      .mockResolvedValueOnce(answer(404, { error: { message: 'Foto não encontrada.' } }))
      .mockResolvedValueOnce(answer(503, { error: { message: 'indisponível' } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.updateMyName('Novo')).resolves.toEqual({ name: 'Novo' });
    await expect(api.uploadMyAvatar(jpeg())).resolves.toEqual({ avatarVersion: 'v2' });
    await expect(api.getMemberAvatar('m 1', 'x/y')).resolves.toBeNull();
    await expect(api.getMyAvatar()).rejects.toThrow();

    expect(fetchMock.mock.calls[0][0]).toMatch(/\/auth\/me$/);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'PATCH', body: JSON.stringify({ name: 'Novo' }) });
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'PUT' });
    expect(fetchMock.mock.calls[1][1].headers['Content-Type']).toBe('image/jpeg');
    expect(fetchMock.mock.calls[2][0]).toContain('/ministries/m%201/members/x%2Fy/avatar');
  });
});

describe('ProfileModal', () => {
  const user = { name: 'Ana', email: 'ana@x.test' };

  it('saves the name and reports what changed', async () => {
    const update = vi.spyOn(api, 'updateMyName').mockResolvedValue({ name: 'Ana Lima' });
    const onSaved = vi.fn();
    render(<ProfileModal user={user} onClose={() => {}} onSaved={onSaved} />);

    const save = screen.getByRole('button', { name: 'Salvar nome' });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Nome de exibição'), ' Lima');
    await userEvent.click(save);

    expect(update).toHaveBeenCalledWith('Ana Lima');
    expect(onSaved).toHaveBeenCalledWith({ name: 'Ana Lima' });
    expect(await screen.findByRole('status')).toHaveTextContent('Nome atualizado.');
  });

  it('crops, sends and removes the photo', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 800, height: 600, close })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      { clearRect: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn() } as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(jpeg()));
    const upload = vi.spyOn(api, 'uploadMyAvatar').mockResolvedValue({ avatarVersion: 'v9' });
    const remove = vi.spyOn(api, 'removeMyAvatar').mockResolvedValue();
    vi.spyOn(api, 'getMyAvatar').mockResolvedValue(jpeg());
    const onSaved = vi.fn();
    const { rerender } = render(<ProfileModal user={user} onClose={() => {}} onSaved={onSaved} />);

    await userEvent.upload(screen.getByLabelText('Escolher foto'), new File(['x'], 'a.png', { type: 'image/png' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Usar esta foto' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ avatarVersion: 'v9' }));
    expect(upload).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalled();

    rerender(<ProfileModal user={{ ...user, avatarVersion: 'v9' }} onClose={() => {}} onSaved={onSaved} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remover foto' }));
    expect(remove).toHaveBeenCalled();
    await waitFor(() => expect(onSaved).toHaveBeenLastCalledWith({ avatarVersion: undefined }));
  });

  it('refuses a huge file and shows what the server answers', async () => {
    const bitmap = vi.fn();
    vi.stubGlobal('createImageBitmap', bitmap);
    vi.spyOn(api, 'removeMyAvatar').mockRejectedValue(new Error('Fotos indisponíveis no momento.'));
    vi.spyOn(api, 'getMyAvatar').mockResolvedValue(null);
    render(<ProfileModal user={{ ...user, avatarVersion: 'v1' }} onClose={() => {}} onSaved={() => {}} />);

    const huge = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    Object.defineProperty(huge, 'size', { value: 10 * 1024 * 1024 + 1 });
    await userEvent.upload(screen.getByLabelText('Trocar foto'), huge);
    expect(screen.getByRole('alert')).toHaveTextContent('10 MB');
    expect(bitmap).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Remover foto' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Fotos indisponíveis');
  });
});

describe('leader e-mail in the participant selector', () => {
  const members = [{ id: 'm-b', userId: 'u-b', name: 'Bia Souza', email: 'bia@x.test', role: 'member' }];

  it('shows the e-mail under the name when the leader picks team members', async () => {
    vi.spyOn(api, 'getTeams').mockResolvedValue([
      { id: 't1', ministryId: 'm1', name: 'Vozes', memberIds: ['m-b'], createdAt: '', updatedAt: '' },
    ] as never);
    vi.spyOn(api, 'getMinistryMembers').mockResolvedValue(members);
    render(<TeamsView ministryId="m1" isAdmin onBack={() => {}} showToast={() => {}} />);

    await screen.findByText('Vozes');
    expect(screen.queryByText('bia@x.test')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /nova equipe|criar equipe|adicionar/i }));
    expect(screen.getByText('bia@x.test')).toBeInTheDocument();
  });
});

describe('participant photos', () => {
  const directory = (loaded: boolean) => ({ loaded, photos: new Map([['m-a', 'v1'], ['m-b', undefined]]) });

  it('uses the member id of the participant, also with the peer list that has no user ids', () => {
    expect(participantPhoto({ id: 'u-a', memberId: 'm-a' } as { id: string }, directory(true)))
      .toEqual({ memberId: 'm-a', version: 'v1', probe: false });
    expect(participantPhoto({ id: 'm-b' }, directory(true))).toMatchObject({ version: undefined, probe: false });
  });

  it('asks the server only for people the list cannot tell about, and only once it has loaded', () => {
    expect(participantPhoto({ id: 'u-old' }, directory(true))).toMatchObject({ memberId: 'u-old', probe: true });
    expect(participantPhoto({ id: 'u-old' }, directory(false))).toMatchObject({ probe: false });
  });

  it('shows a photo to an ordinary member on the schedule screen data', async () => {
    vi.spyOn(api, 'getGroupMembers').mockResolvedValue([{ id: 'm-a', name: 'Ana', role: 'member', avatarVersion: 'v1' }] as never);
    vi.spyOn(api, 'getRoles').mockResolvedValue([] as never);
    const getPhoto = vi.spyOn(api, 'getMemberAvatar').mockResolvedValue(jpeg());

    function Team() {
      const loaded = useMemberDirectory('m1');
      return <Avatar {...participantPhoto({ id: 'u-a', memberId: 'm-a' } as { id: string }, loaded)} name="Ana" className="lv-avatar" />;
    }
    const { container } = render(
      <AvatarMinistryContext.Provider value="m1"><Team /></AvatarMinistryContext.Provider>,
    );

    await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
    expect(getPhoto).toHaveBeenCalledTimes(1);
    expect(getPhoto).toHaveBeenCalledWith('m1', 'm-a');
  });
});
