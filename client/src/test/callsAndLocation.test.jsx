import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatWindow } from '../components/messages/ChatWindow';
import { LocationMessageCard } from '../components/messages/LocationMessageCard';
import { LocationShareModal } from '../components/messages/LocationShareModal';
import { UnifiedCallButton } from '../components/messages/UnifiedCallButton';
import { mapMediaPermissionError } from '../services/webrtcEngine';
import {
  buildGoogleMapsUrl,
  computeCallDurationSeconds,
  formatCallDuration,
  formatCoordinates,
  generateCallId,
  GOOGLE_MAPS_QUERY_PREFIX,
  isCallExpired,
  isValidCallStatusTransition,
  validateLocationPayload,
} from '../utils/callValidation';
import { validateMessagePayload } from '../utils/messageValidation';

const originalGeolocation = navigator.geolocation;

afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: originalGeolocation,
  });
});

describe('Voice & Video Calling — Validation & Lifecycle Rules', () => {
  it('enforces valid call state transitions and locks terminal states', () => {
    expect(isValidCallStatusTransition('ringing', 'accepted')).toBe(true);
    expect(isValidCallStatusTransition('accepted', 'connecting')).toBe(true);
    expect(isValidCallStatusTransition('connecting', 'connected')).toBe(true);
    expect(isValidCallStatusTransition('connected', 'ended')).toBe(true);
    expect(isValidCallStatusTransition('ringing', 'rejected')).toBe(true);
    expect(isValidCallStatusTransition('ringing', 'missed')).toBe(true);
    expect(isValidCallStatusTransition('ringing', 'cancelled')).toBe(true);

    // Terminal states must never return to active/ringing
    expect(isValidCallStatusTransition('ended', 'ringing')).toBe(false);
    expect(isValidCallStatusTransition('rejected', 'connected')).toBe(false);
    expect(isValidCallStatusTransition('missed', 'accepted')).toBe(false);
    expect(isValidCallStatusTransition('cancelled', 'connected')).toBe(false);
    expect(isValidCallStatusTransition('failed', 'connecting')).toBe(false);
  });

  it('generates unique call IDs, detects expired calls, and formats durations cleanly', () => {
    const id1 = generateCallId();
    const id2 = generateCallId();
    expect(id1).toMatch(/^CALL-/);
    expect(id1).not.toBe(id2);

    const now = Date.now();
    expect(isCallExpired({ status: 'ringing', expiresAt: now + 30000 }, now)).toBe(false);
    expect(isCallExpired({ status: 'ringing', expiresAt: now - 1000 }, now)).toBe(true);
    expect(isCallExpired({ status: 'ended', expiresAt: now + 30000 }, now)).toBe(true);

    expect(formatCallDuration(0)).toBe('00:00');
    expect(formatCallDuration(75)).toBe('01:15');
    expect(formatCallDuration(3665)).toBe('1:01:05');

    expect(
      computeCallDurationSeconds({
        connectedAt: new Date(now - 92000),
        endedAt: new Date(now),
      })
    ).toBe(92);
  });

  it('maps WebRTC media permission errors to clear user-friendly messages', () => {
    expect(mapMediaPermissionError({ name: 'NotAllowedError' }, 'voice')).toMatch(/microphone/i);
    expect(mapMediaPermissionError({ name: 'NotAllowedError' }, 'video')).toMatch(
      /camera and microphone/i
    );
    expect(mapMediaPermissionError({ name: 'NotFoundError' }, 'voice')).toMatch(/no microphone/i);
    expect(mapMediaPermissionError({ name: 'NotReadableError' }, 'video')).toMatch(
      /another application/i
    );
  });
});

describe('Google Maps Location Sharing — Validation & Formatting', () => {
  it('generates exact Google Maps search URLs and rejects invalid coordinates or spoofed domains', () => {
    const url = buildGoogleMapsUrl(27.717245, 85.32396);
    expect(url).toBe(`${GOOGLE_MAPS_QUERY_PREFIX}27.717245,85.32396`);
    expect(() => buildGoogleMapsUrl(95, 85)).toThrow();
    expect(() => buildGoogleMapsUrl(27, -185)).toThrow();

    expect(formatCoordinates(27.71724, 85.324)).toBe('27.71724° N, 85.32400° E');

    const badUrl = validateLocationPayload({
      latitude: 27.7172,
      longitude: 85.324,
      mapsUrl: 'https://evil.example.com/?q=27.7,85.3',
    });
    expect(badUrl.valid).toBe(false);

    const validMsg = validateMessagePayload({
      text: '',
      messageType: 'location',
      location: {
        latitude: 27.71724,
        longitude: 85.324,
        accuracyMeters: 16.4,
        label: 'At Clinic Gate',
      },
    });
    expect(validMsg.valid).toBe(true);
    expect(validMsg.value.messageType).toBe('location');
    expect(validMsg.value.location.mapsUrl).toBe(`${GOOGLE_MAPS_QUERY_PREFIX}27.71724,85.324`);
    expect(validMsg.value.location.accuracyMeters).toBe(16);
  });
});

describe('Module 1 — Unified Call Button UI & Interactions', () => {
  it('shows only ONE Call icon by default, expands Voice/Video on click, and collapses on select, Escape, outside click, or toggle', () => {
    const onVoice = vi.fn();
    const onVideo = vi.fn();

    render(
      <div>
        <button type="button">Outside Area</button>
        <UnifiedCallButton
          peerName="Sara"
          onSelectVoiceCall={onVoice}
          onSelectVideoCall={onVideo}
        />
      </div>
    );

    // Default state: only single Call button visible, Voice/Video hidden
    const callTrigger = screen.getByRole('button', { name: /call sara/i });
    expect(callTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menuitem', { name: /voice call/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /video call/i })).not.toBeInTheDocument();

    // Open popover
    fireEvent.click(callTrigger);
    expect(callTrigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: /voice call/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /video call/i })).toBeInTheDocument();

    // Select Voice Call -> triggers handler and closes menu
    fireEvent.click(screen.getByRole('menuitem', { name: /voice call/i }));
    expect(onVoice).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menuitem', { name: /voice call/i })).not.toBeInTheDocument();

    // Reopen and close via Escape
    fireEvent.click(callTrigger);
    expect(screen.getByRole('menuitem', { name: /video call/i })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menuitem', { name: /video call/i })).not.toBeInTheDocument();

    // Reopen and close via clicking outside
    fireEvent.click(callTrigger);
    expect(screen.getByRole('menuitem', { name: /video call/i })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText('Outside Area'));
    expect(screen.queryByRole('menuitem', { name: /video call/i })).not.toBeInTheDocument();

    // Reopen and close via clicking trigger again
    fireEvent.click(callTrigger);
    expect(screen.getByRole('menuitem', { name: /video call/i })).toBeInTheDocument();
    fireEvent.click(callTrigger);
    expect(screen.queryByRole('menuitem', { name: /video call/i })).not.toBeInTheDocument();
  });
});

describe('Module 6 & 7 — LocationShareModal, LocationMessageCard & ChatWindow Integration', () => {
  it('captures location once on explicit open, previews Google Maps link, and shares only after Confirm', async () => {
    const getCurrentPosition = vi.fn((success) => {
      success({
        coords: {
          latitude: 27.717245,
          longitude: 85.32396,
          accuracy: 14,
        },
      });
    });

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });

    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <LocationShareModal
        open
        peerName="Sara"
        onClose={onClose}
        onConfirmShare={onConfirm}
      />
    );

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    const expectedUrl = `${GOOGLE_MAPS_QUERY_PREFIX}27.717245,85.32396`;
    expect(await screen.findByText(expectedUrl)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/optional note/i), {
      target: { value: 'Waiting near main pharmacy gate' },
    });
    fireEvent.click(screen.getByRole('button', { name: /share location/i }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          latitude: 27.717245,
          longitude: 85.32396,
          mapsUrl: expectedUrl,
          note: 'Waiting near main pharmacy gate',
        })
      );
    });
  });

  it('handles location permission denial gracefully with retry option', async () => {
    const getCurrentPosition = vi.fn((_, errorCb) => {
      errorCb({ code: 1, message: 'User denied Geolocation' });
    });

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });

    render(
      <LocationShareModal
        open
        peerName="Sara"
        onClose={vi.fn()}
        onConfirmShare={vi.fn()}
      />
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/permission was denied/i);
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('renders LocationMessageCard inside ChatWindow and wires single Call button to Video Call', () => {
    const onStartCall = vi.fn();
    const mapsUrl = `${GOOGLE_MAPS_QUERY_PREFIX}27.717245,85.32396`;

    render(
      <MemoryRouter>
        <ChatWindow
          currentUid="u1"
          selectedContact={{
            peerUid: 'u2',
            name: 'Sara Khan',
            photo: '',
            profileTag: 'family_member',
            canMessage: true,
            presence: { online: true, lastSeenAt: new Date() },
          }}
          messages={[
            {
              id: 'loc-1',
              messageId: 'loc-1',
              senderId: 'u2',
              senderName: 'Sara Khan',
              recipientId: 'u1',
              text: 'At clinic reception',
              messageType: 'location',
              location: {
                latitude: 27.717245,
                longitude: 85.32396,
                mapsUrl,
                accuracyMeters: 12,
                label: 'Shared Current Location',
              },
              read: true,
              createdAt: new Date(),
            },
          ]}
          isOnline
          onSendMessage={vi.fn()}
          onRetryMessage={vi.fn()}
          onStartCall={onStartCall}
        />
      </MemoryRouter>
    );

    const mapsLink = screen.getByRole('link', { name: /view on google maps/i });
    expect(mapsLink).toHaveAttribute('href', mapsUrl);
    expect(mapsLink).toHaveAttribute('target', '_blank');
    expect(mapsLink).toHaveAttribute('rel', 'noopener noreferrer');

    // Unified Call button opens Video Call option
    fireEvent.click(screen.getByRole('button', { name: /call sara khan/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /video call/i }));
    expect(onStartCall).toHaveBeenCalledWith('video');
  });

  it('renders standalone LocationMessageCard safely with fallback Google Maps URL', () => {
    render(
      <LocationMessageCard
        location={{ latitude: 27.7, longitude: 85.33, label: 'Clinic' }}
        text="Clinic"
      />
    );
    const link = screen.getByRole('link', { name: /view on google maps/i });
    expect(link).toHaveAttribute('href', `${GOOGLE_MAPS_QUERY_PREFIX}27.7,85.33`);
  });
});
