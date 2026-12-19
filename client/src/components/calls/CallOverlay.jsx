import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  RefreshCw,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCall } from '../../context/CallContext';
import { usePreferences } from '../../context/PreferencesContext';
import { applyAudioOutputDevice } from '../../services/webrtcEngine';
import { formatCallDuration } from '../../utils/callValidation';

function playSoftRingPulse(audioCtxRef) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime);
    osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.48);
  } catch {
    // Ignore autoplay restriction errors
  }
}

export function CallOverlay() {
  const { t } = usePreferences();
  const {
    incomingCall,
    activeCall,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    canSwitchCamera,
    audioOutputs,
    selectedAudioOutputId,
    speakerEnabled,
    supportsAudioOutputSwitch,
    durationSeconds,
    callError,
    acceptIncomingCall,
    rejectIncomingCall,
    endActiveCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    toggleSpeaker,
    selectAudioOutput,
    dismissCallError,
  } = useCall();

  const remoteAudioRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);
  const ringAudioCtxRef = useRef(null);
  const [showAudioMenu, setShowAudioMenu] = useState(false);

  // Bind remote MediaStream to audio/video element
  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream || null;
      remoteVideoRef.current.muted = !speakerEnabled;
      if (remoteStream) {
        remoteVideoRef.current.play?.().catch(() => {});
      }
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream || null;
      remoteAudioRef.current.muted = !speakerEnabled;
      if (remoteStream) {
        remoteAudioRef.current.play?.().catch(() => {});
      }
    }
  }, [remoteStream, speakerEnabled, activeCall?.callType]);

  // Bind local MediaStream to local preview <video>
  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream || null;
      if (localStream) {
        localVideoRef.current.play?.().catch(() => {});
      }
    }
  }, [localStream, activeCall?.callType]);

  // Apply selected audio output device via setSinkId when supported
  useEffect(() => {
    if (!selectedAudioOutputId) return;
    if (remoteAudioRef.current) {
      applyAudioOutputDevice(remoteAudioRef.current, selectedAudioOutputId);
    }
    if (remoteVideoRef.current) {
      applyAudioOutputDevice(remoteVideoRef.current, selectedAudioOutputId);
    }
  }, [selectedAudioOutputId, activeCall?.callType]);

  // Gentle incoming call ringtone pulse (stops immediately once answered/rejected)
  useEffect(() => {
    if (!incomingCall || activeCall) return undefined;
    playSoftRingPulse(ringAudioCtxRef);
    const interval = setInterval(() => {
      playSoftRingPulse(ringAudioCtxRef);
    }, 2400);
    return () => clearInterval(interval);
  }, [incomingCall, activeCall]);

  // Error toast banner when a call couldn't start (e.g., mic denied or peer busy)
  const errorToast = callError ? (
    <div className="call-error-toast" role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      <span>{callError}</span>
      <button
        type="button"
        className="btn-icon-plain"
        onClick={dismissCallError}
        aria-label={t('common.close')}
      >
        <X size={16} />
      </button>
    </div>
  ) : null;

  // 1. Incoming Call Screen
  if (incomingCall && !activeCall) {
    const isVideo = incomingCall.callType === 'video';
    const callerName = incomingCall.callerName || 'Connected User';
    const callerInitial = callerName.charAt(0).toUpperCase();

    return (
      <>
        {errorToast}
        <div
          className="call-incoming-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t('calls.incomingCall')}
        >
          <div className="call-incoming-card">
            <div className="call-incoming-badge">
              {isVideo ? <Video size={14} /> : <PhoneIncoming size={14} />}
              <span>{isVideo ? t('calls.incomingVideoCall') : t('calls.incomingVoiceCall')}</span>
            </div>

            <div className="call-avatar-ring call-avatar-ring-pulse">
              {incomingCall.callerPhoto ? (
                <img src={incomingCall.callerPhoto} alt={callerName} />
              ) : (
                <span>{callerInitial}</span>
              )}
            </div>

            <h2 className="call-peer-name">{callerName}</h2>
            <p className="call-status-subtext">
              {isVideo ? t('calls.videoCallLabel') : t('calls.voiceCallLabel')} · Medi Reminder
            </p>

            <div className="call-incoming-actions">
              <button
                type="button"
                className="call-action-pill call-action-reject"
                onClick={() => rejectIncomingCall('declined')}
              >
                <PhoneOff size={20} />
                <span>{t('calls.reject')}</span>
              </button>
              <button
                type="button"
                className="call-action-pill call-action-accept"
                onClick={acceptIncomingCall}
              >
                {isVideo ? <Video size={20} /> : <Phone size={20} />}
                <span>{t('calls.accept')}</span>
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  // 2. Active / Outgoing Call Screen (Voice or Video)
  if (!activeCall) {
    return errorToast;
  }

  const isVideo = activeCall.callType === 'video';
  const peerName = activeCall.peerName || 'Connected User';
  const peerInitial = peerName.charAt(0).toUpperCase();
  const isConnected = activeCall.status === 'connected';
  const isRingingOrCalling = activeCall.status === 'calling' || activeCall.status === 'ringing';
  const hasRemoteVideoTrack = Boolean(
    remoteStream && remoteStream.getVideoTracks().some((tr) => tr.readyState === 'live')
  );

  const renderAudioOutputControl = () => {
    if (supportsAudioOutputSwitch && audioOutputs.length > 1) {
      return (
        <div className="call-control-dropdown-wrap">
          <button
            type="button"
            className={`call-ctrl-btn ${!speakerEnabled ? 'is-off' : ''}`}
            onClick={() => setShowAudioMenu((prev) => !prev)}
            aria-label={t('calls.speaker')}
            title={t('calls.speaker')}
          >
            {speakerEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
            <span>{t('calls.speaker')}</span>
          </button>

          {showAudioMenu && (
            <div className="call-audio-popover" role="menu">
              <button
                type="button"
                className={`call-audio-option ${!speakerEnabled ? 'active' : ''}`}
                onClick={() => {
                  toggleSpeaker();
                  setShowAudioMenu(false);
                }}
              >
                {speakerEnabled ? t('calls.muteSpeaker') : t('calls.unmuteSpeaker')}
              </button>
              {audioOutputs.map((dev) => (
                <button
                  key={dev.deviceId}
                  type="button"
                  className={`call-audio-option ${
                    selectedAudioOutputId === dev.deviceId ? 'active' : ''
                  }`}
                  onClick={() => {
                    selectAudioOutput(dev.deviceId);
                    if (!speakerEnabled) toggleSpeaker();
                    setShowAudioMenu(false);
                  }}
                >
                  {dev.label}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    return (
      <button
        type="button"
        className={`call-ctrl-btn ${!speakerEnabled ? 'is-off' : ''}`}
        onClick={toggleSpeaker}
        aria-label={speakerEnabled ? t('calls.muteSpeaker') : t('calls.unmuteSpeaker')}
        title={t('calls.speaker')}
      >
        {speakerEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
        <span>{speakerEnabled ? t('calls.speaker') : t('calls.muted')}</span>
      </button>
    );
  };

  if (isVideo) {
    return (
      <>
        {errorToast}
        <div
          className="call-screen-overlay call-screen-video"
          role="dialog"
          aria-modal="true"
          aria-label={t('calls.videoCallLabel')}
        >
          {/* Main Remote Video View */}
          <div className="call-remote-video-stage">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`call-remote-video ${hasRemoteVideoTrack && isConnected ? 'is-live' : ''}`}
            />

            {(!hasRemoteVideoTrack || !isConnected) && (
              <div className="call-video-waiting-placeholder">
                <div
                  className={`call-avatar-ring ${
                    isRingingOrCalling ? 'call-avatar-ring-pulse' : ''
                  }`}
                >
                  {activeCall.peerPhoto ? (
                    <img src={activeCall.peerPhoto} alt={peerName} />
                  ) : (
                    <span>{peerInitial}</span>
                  )}
                </div>
                <h2 className="call-peer-name">{peerName}</h2>
                <p className="call-status-pill">{activeCall.statusLabel}</p>
              </div>
            )}
          </div>

          {/* Top Bar */}
          <div className="call-video-topbar">
            <div className="call-video-peer-meta">
              <strong>{peerName}</strong>
              <span className="call-video-status-line">
                <span className={`call-live-dot ${isConnected ? 'connected' : ''}`} />
                {isConnected
                  ? `${t('calls.connected')} · ${formatCallDuration(durationSeconds)}`
                  : activeCall.statusLabel}
              </span>
            </div>
          </div>

          {/* Local Picture-in-Picture Video Preview */}
          <div className="call-local-pip">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`call-local-video ${isCameraOff ? 'is-hidden' : ''}`}
            />
            {isCameraOff && (
              <div className="call-local-camera-off">
                <CameraOff size={20} />
                <span>{t('calls.cameraOff')}</span>
              </div>
            )}
          </div>

          {/* Bottom Controls Dock */}
          <div className="call-controls-bar">
            <button
              type="button"
              className={`call-ctrl-btn ${isMuted ? 'is-off' : ''}`}
              onClick={toggleMute}
              aria-label={isMuted ? t('calls.unmute') : t('calls.mute')}
            >
              {isMuted ? <MicOff size={20} /> : <Mic size={20} />}
              <span>{isMuted ? t('calls.unmute') : t('calls.mute')}</span>
            </button>

            <button
              type="button"
              className={`call-ctrl-btn ${isCameraOff ? 'is-off' : ''}`}
              onClick={toggleCamera}
              aria-label={isCameraOff ? t('calls.cameraOn') : t('calls.cameraOff')}
            >
              {isCameraOff ? <CameraOff size={20} /> : <Camera size={20} />}
              <span>{isCameraOff ? t('calls.cameraOff') : t('calls.camera')}</span>
            </button>

            {canSwitchCamera && (
              <button
                type="button"
                className="call-ctrl-btn"
                onClick={switchCamera}
                aria-label={t('calls.switchCamera')}
              >
                <RefreshCw size={20} />
                <span>{t('calls.flip')}</span>
              </button>
            )}

            {renderAudioOutputControl()}

            <button
              type="button"
              className="call-ctrl-btn call-ctrl-end"
              onClick={endActiveCall}
              aria-label={t('calls.endCall')}
            >
              <PhoneOff size={20} />
              <span>{t('calls.endCall')}</span>
            </button>
          </div>
        </div>
      </>
    );
  }

  // Active / Outgoing Voice Call Screen
  return (
    <>
      {errorToast}
      <div
        className="call-screen-overlay call-screen-voice"
        role="dialog"
        aria-modal="true"
        aria-label={t('calls.voiceCallLabel')}
      >
        <audio ref={remoteAudioRef} autoPlay playsInline style={{ display: 'none' }} />

        <div className="call-voice-card">
          <div className="call-incoming-badge">
            <Phone size={14} />
            <span>{t('calls.voiceCallLabel')}</span>
          </div>

          <div
            className={`call-avatar-ring call-avatar-ring-lg ${
              isRingingOrCalling ? 'call-avatar-ring-pulse' : ''
            }`}
          >
            {activeCall.peerPhoto ? (
              <img src={activeCall.peerPhoto} alt={peerName} />
            ) : (
              <span>{peerInitial}</span>
            )}
          </div>

          <h2 className="call-peer-name">{peerName}</h2>

          <p className="call-status-pill">
            <span className={`call-live-dot ${isConnected ? 'connected' : ''}`} />
            {isConnected ? t('calls.connected') : activeCall.statusLabel}
          </p>

          <div className="call-duration-display" aria-live="polite">
            {isConnected ? formatCallDuration(durationSeconds) : '—:—'}
          </div>

          <div className="call-controls-bar call-controls-bar-voice">
            <button
              type="button"
              className={`call-ctrl-btn ${isMuted ? 'is-off' : ''}`}
              onClick={toggleMute}
              aria-label={isMuted ? t('calls.unmute') : t('calls.mute')}
            >
              {isMuted ? <MicOff size={20} /> : <Mic size={20} />}
              <span>{isMuted ? t('calls.unmute') : t('calls.mute')}</span>
            </button>

            {renderAudioOutputControl()}

            <button
              type="button"
              className="call-ctrl-btn call-ctrl-end"
              onClick={endActiveCall}
              aria-label={t('calls.endCall')}
            >
              <PhoneOff size={20} />
              <span>{t('calls.endCall')}</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
