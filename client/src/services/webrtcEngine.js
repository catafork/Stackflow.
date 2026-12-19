/**
 * Real WebRTC peer connection & media device engine for Medi Reminder
 * 1-to-1 Voice & Video Calling.
 *
 * - Uses browser WebRTC (RTCPeerConnection + MediaDevices) directly for media transport.
 * - Buffers remote ICE candidates safely until remote description is applied.
 * - Never reports Connected until WebRTC confirms connected/completed state.
 * - Attempts ICE restart on temporary network disconnection before failing.
 * - Guarantees complete media track stop() & RTCPeerConnection.close() cleanup.
 */

export function mapMediaPermissionError(err, callType = 'voice') {
  const name = err?.name || '';
  const isVideo = callType === 'video';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return isVideo
      ? 'Camera and microphone access was denied. Please allow permissions in your browser settings to join a video call.'
      : 'Microphone access was denied. Please allow microphone permission in your browser settings to place or answer a voice call.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return isVideo
      ? 'No camera or microphone was detected on this device.'
      : 'No microphone was detected on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your microphone or camera is currently in use by another application. Close the other app and try again.';
  }
  if (name === 'OverconstrainedError') {
    return 'The requested camera configuration is not supported on this device.';
  }
  if (name === 'SecurityError') {
    return 'Calling requires a secure HTTPS connection (or localhost).';
  }
  return err?.message || 'Unable to access media devices for this call.';
}

/**
 * Requests local microphone (voice) or camera + microphone (video).
 */
export async function requestLocalMedia(callType = 'voice', facingMode = 'user') {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      'Your browser does not support WebRTC media access here. Use a modern browser over HTTPS or localhost.'
    );
  }

  const audioConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  const constraints =
    callType === 'video'
      ? {
          audio: audioConstraints,
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
          },
        }
      : {
          audio: audioConstraints,
          video: false,
        };

  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    // Fallback for video devices that reject facingMode ideal constraint
    if (callType === 'video' && err?.name === 'OverconstrainedError') {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: true,
        });
      } catch (fallbackErr) {
        throw new Error(mapMediaPermissionError(fallbackErr, callType));
      }
    }
    throw new Error(mapMediaPermissionError(err, callType));
  }
}

export async function listAudioOutputDevices() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audiooutput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Audio Output ${idx + 1}`,
      }));
  } catch {
    return [];
  }
}

export async function hasMultipleCameras() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return false;
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput').length > 1;
  } catch {
    return false;
  }
}

export function isAudioOutputSelectionSupported() {
  if (typeof HTMLMediaElement === 'undefined') return false;
  return typeof HTMLMediaElement.prototype.setSinkId === 'function';
}

export async function applyAudioOutputDevice(mediaElement, deviceId) {
  if (!mediaElement || typeof mediaElement.setSinkId !== 'function' || !deviceId) {
    return false;
  }
  try {
    await mediaElement.setSinkId(deviceId);
    return true;
  } catch {
    return false;
  }
}

export function stopMediaStream(stream) {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore already-stopped track errors
      }
    });
  } catch {
    // Ignore
  }
}

/**
 * Creates a managed RTCPeerConnection session with safe ICE candidate buffering,
 * automatic ICE restart recovery on transient disconnects, and guaranteed resource cleanup.
 */
export function createWebRtcSession({
  iceServers,
  localStream,
  callType = 'voice',
  onIceCandidate,
  onRemoteStream,
  onConnected,
  onReconnecting,
  onFailed,
}) {
  if (typeof RTCPeerConnection === 'undefined') {
    throw new Error('WebRTC is not supported in this browser.');
  }

  const pc = new RTCPeerConnection({
    iceServers,
    iceCandidatePoolSize: 4,
  });

  const remoteStream = new MediaStream();
  let remoteDescriptionApplied = false;
  let pendingRemoteCandidates = [];
  let isClosed = false;
  let disconnectTimer = null;
  let reconnectAttempted = false;
  let confirmedConnected = false;
  let currentFacingMode = 'user';

  // Attach local tracks
  if (localStream) {
    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });
  }

  pc.onicecandidate = (event) => {
    if (isClosed || !event.candidate) return;
    onIceCandidate?.(event.candidate);
  };

  pc.ontrack = (event) => {
    if (isClosed) return;
    const incomingStream = event.streams?.[0];
    if (incomingStream) {
      incomingStream.getTracks().forEach((track) => {
        if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track);
        }
      });
    } else if (event.track) {
      if (!remoteStream.getTracks().some((t) => t.id === event.track.id)) {
        remoteStream.addTrack(event.track);
      }
    }
    onRemoteStream?.(remoteStream);
  };

  const handleStateEvaluation = () => {
    if (isClosed) return;
    const connState = pc.connectionState;
    const iceState = pc.iceConnectionState;

    if (connState === 'connected' || iceState === 'connected' || iceState === 'completed') {
      if (disconnectTimer) {
        clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
      reconnectAttempted = false;
      if (!confirmedConnected) {
        confirmedConnected = true;
      }
      onConnected?.();
      return;
    }

    if (connState === 'disconnected' || iceState === 'disconnected') {
      onReconnecting?.();
      if (!reconnectAttempted && typeof pc.restartIce === 'function') {
        reconnectAttempted = true;
        try {
          pc.restartIce();
        } catch {
          // Ignore if browser disallows restartIce in current signaling state
        }
      }
      if (!disconnectTimer) {
        disconnectTimer = setTimeout(() => {
          if (
            !isClosed &&
            pc.connectionState !== 'connected' &&
            pc.iceConnectionState !== 'connected' &&
            pc.iceConnectionState !== 'completed'
          ) {
            onFailed?.('Connection was interrupted and could not reconnect.');
          }
        }, 12000);
      }
      return;
    }

    if (connState === 'failed' || iceState === 'failed') {
      if (disconnectTimer) {
        clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
      onFailed?.(
        'Could not establish a media connection. Your network may require a TURN relay server.'
      );
    }
  };

  pc.onconnectionstatechange = handleStateEvaluation;
  pc.oniceconnectionstatechange = handleStateEvaluation;

  async function flushPendingCandidates() {
    if (!remoteDescriptionApplied || isClosed) return;
    const queued = pendingRemoteCandidates;
    pendingRemoteCandidates = [];
    for (const candidateInit of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
      } catch {
        // Ignore stale candidates after renegotiation/close
      }
    }
  }

  return {
    pc,
    remoteStream,
    getFacingMode: () => currentFacingMode,

    async createOffer() {
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: callType === 'video',
      });
      await pc.setLocalDescription(offer);
      return { type: offer.type, sdp: offer.sdp };
    },

    async applyRemoteOfferAndCreateAnswer(offer) {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      remoteDescriptionApplied = true;
      await flushPendingCandidates();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      return { type: answer.type, sdp: answer.sdp };
    },

    async applyRemoteAnswer(answer) {
      if (pc.currentRemoteDescription) return;
      await pc.setRemoteDescription(new RTCSessionDescription(answer));
      remoteDescriptionApplied = true;
      await flushPendingCandidates();
    },

    async addRemoteIceCandidate(candidateInit) {
      if (isClosed || !candidateInit?.candidate) return;
      if (!remoteDescriptionApplied) {
        pendingRemoteCandidates.push(candidateInit);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
      } catch {
        // Ignore non-fatal candidate errors
      }
    },

    setMicrophoneMuted(muted) {
      if (!localStream) return;
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
    },

    setCameraEnabled(enabled) {
      if (!localStream) return;
      localStream.getVideoTracks().forEach((track) => {
        track.enabled = Boolean(enabled);
      });
    },

    async switchCamera() {
      if (callType !== 'video' || !localStream || isClosed) return currentFacingMode;
      const nextFacing = currentFacingMode === 'user' ? 'environment' : 'user';
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing } },
        audio: false,
      });
      const newVideoTrack = newStream.getVideoTracks()[0];
      if (!newVideoTrack) return currentFacingMode;

      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      }

      const oldTracks = localStream.getVideoTracks();
      oldTracks.forEach((oldTrack) => {
        localStream.removeTrack(oldTrack);
        oldTrack.stop();
      });
      localStream.addTrack(newVideoTrack);
      currentFacingMode = nextFacing;
      return currentFacingMode;
    },

    close() {
      if (isClosed) return;
      isClosed = true;
      if (disconnectTimer) {
        clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // Ignore
      }
      stopMediaStream(localStream);
      stopMediaStream(remoteStream);
    },
  };
}
