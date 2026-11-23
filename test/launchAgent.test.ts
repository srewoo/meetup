import { describe, expect, it } from 'vitest';
import { agentPlistPath, launchAgentPlist } from '../src/main/launchAgent';

describe('launchAgentPlist', () => {
  const plist = launchAgentPlist('/Applications/meetUp.app/Contents/MacOS/meetUp');

  it('starts at login and restarts only after a crash', () => {
    expect(plist).toContain('<key>Label</key><string>com.meetup.agentwidget</string>');
    expect(plist).toContain('<string>/Applications/meetUp.app/Contents/MacOS/meetUp</string>');
    expect(plist).toContain('<key>RunAtLoad</key><true/>');
    expect(plist).toContain('<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>');
  });

  it('escapes the executable path as XML', () => {
    expect(launchAgentPlist('/A&B/<x>"')).toContain('<string>/A&amp;B/&lt;x&gt;&quot;</string>');
  });

  it('lives in the user LaunchAgents folder', () => {
    expect(agentPlistPath('/Users/me')).toBe('/Users/me/Library/LaunchAgents/com.meetup.agentwidget.plist');
  });
});
