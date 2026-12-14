import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../api';
import { initialsOf, loadAvatarUrl } from './avatar-cache';

/** The active ministry, whose members' photos the signed-in person may see. */
export const AvatarMinistryContext = createContext('');

interface AvatarProps {
  name: string;
  className: string;
  /** Member id or user id in the active ministry. */
  memberId?: string;
  /** Changes with the picture; absent when the person has no photo. */
  version?: string;
  /** Ask the server even without a known version (schedule participants and comment authors). */
  probe?: boolean;
  /** The signed-in person's own photo, which needs no ministry. */
  own?: boolean;
  title?: string;
  style?: React.CSSProperties;
}

/** A person's photo, or their initials. Decorative: the name is always written next to it. */
export function Avatar({ name, className, memberId, version, probe, own, title, style }: AvatarProps) {
  const ministryId = useContext(AvatarMinistryContext);
  const wanted = version || probe;
  const key = own
    ? version && `me@${version}`
    : wanted && ministryId && memberId && `${ministryId}/${memberId}@${version ?? 'probe'}`;
  const [photo, setPhoto] = useState<{ key: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!key) return;
    let active = true;
    const fetchPhoto = () => (own ? api.getMyAvatar() : api.getMemberAvatar(ministryId, memberId!));
    void loadAvatarUrl(key, fetchPhoto).then((url) => {
      if (active) setPhoto({ key, url });
    });
    return () => {
      active = false;
    };
  }, [key, own, ministryId, memberId]);

  return (
    <span className={className} aria-hidden="true" title={title} style={style}>
      {key && photo?.key === key && photo.url
        ? <img className="avatar-photo" src={photo.url} alt="" />
        : initialsOf(name)}
    </span>
  );
}

/**
 * Avatar props for a schedule participant. Participants carry the member id (older ones only
 * `id`, which may be a user id that the peer member list does not have: then ask the server).
 */
export function participantPhoto(
  participant: { id: string },
  directory: { photos: Map<string, string | undefined>; loaded: boolean },
) {
  const memberId: string = (participant as { memberId?: string }).memberId || participant.id;
  return {
    memberId,
    version: directory.photos.get(memberId),
    probe: directory.loaded && !directory.photos.has(memberId),
  };
}

/** Photo versions of a loaded member list, looked up by member id or user id. */
export function photoVersions(members: Array<{ id: string; userId?: string; avatarVersion?: string }> | undefined) {
  const byId = new Map<string, string>();
  for (const member of members ?? []) {
    if (!member.avatarVersion) continue;
    byId.set(member.id, member.avatarVersion);
    if (member.userId) byId.set(member.userId, member.avatarVersion);
  }
  return byId;
}
