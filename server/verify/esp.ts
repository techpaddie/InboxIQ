export const OTHER_PROVIDER = 'Other';
export const NO_PROVIDER = 'None';

/** Consumer mailbox domains, checked before MX matching. */
const CONSUMER: [RegExp, string][] = [
  [/^(gmail|googlemail)\.com$/, 'Gmail'],
  [/^(outlook|hotmail|live|msn|passport)\.[a-z.]+$/, 'Outlook.com'],
  [/^(yahoo|ymail|rocketmail)\.[a-z.]+$/, 'Yahoo'],
  [/^(aol|aim)\.[a-z.]+$/, 'AOL'],
  [/^(icloud|me|mac)\.com$/, 'iCloud'],
];

const MX_RULES: [string, string[]][] = [
  ['Google Workspace', ['google.com', 'googlemail.com', 'smtp.goog']],
  ['Microsoft 365', ['outlook.com', 'office365.us', 'mx.microsoft', 'hotmail.com', 'outlook.cn', 'partner.outlook.cn']],
  ['Yahoo', ['yahoodns.net', 'yahoo.com']],
  ['iCloud', ['icloud.com', 'me.com', 'apple.com']],
  ['Zoho Mail', ['zoho.com', 'zoho.eu', 'zoho.in', 'zoho.com.au', 'zoho.jp', 'zoho.sa', 'zohocloud.ca', 'zoho.com.cn', 'zohomail.com']],
  ['Proton Mail', ['protonmail.ch', 'proton.me']],
  ['Fastmail', ['messagingengine.com', 'fastmail.com']],
  ['Yandex', ['yandex.net', 'yandex.ru']],
  ['Mail.ru', ['mail.ru']],
  ['GMX / Mail.com', ['gmx.net', 'gmx.com', 'mail.com']],
  ['Web.de', ['web.de']],
  ['Tuta', ['tutanota.de']],
  ['Amazon WorkMail / SES', ['amazonaws.com', 'awsapps.com']],
  ['GoDaddy', ['secureserver.net']],
  ['Hostinger', ['hostinger.com', 'hostinger.in']],
  ['Titan', ['titan.email']],
  ['Namecheap', ['privateemail.com', 'registrar-servers.com']],
  ['IONOS', ['ionos.com', 'ionos.de', 'ionos.co.uk', 'ionos.fr', 'ionos.es', 'kundenserver.de', '1and1.com', 'perfora.net']],
  ['OVHcloud', ['ovh.net', 'mail.ovh.ca']],
  ['Rackspace', ['emailsrvr.com']],
  ['Proofpoint', ['pphosted.com', 'ppe-hosted.com']],
  ['Mimecast', ['mimecast.com', 'mimecast.co.za', 'mimecast-offshore.com']],
  ['Barracuda', ['barracudanetworks.com', 'ess.barracuda.com']],
  ['Cisco Secure Email', ['iphmx.com']],
  ['Cloudflare Email Routing', ['mx.cloudflare.net']],
  ['ImprovMX', ['improvmx.com']],
  ['Forward Email', ['forwardemail.net']],
  ['Mailgun', ['mailgun.org']],
  ['SendGrid', ['sendgrid.net']],
  ['Migadu', ['migadu.com']],
  ['mailbox.org', ['mailbox.org']],
  ['Gandi', ['gandi.net']],
  ['DreamHost', ['dreamhost.com']],
  ['Bluehost / Newfold', ['bluehost.com', 'hostgator.com', 'websitewelcome.com']],
  ['Strato', ['rzone.de']],
  ['Infomaniak', ['infomaniak.ch']],
  ['Comcast', ['comcast.net']],
  ['Tencent', ['qq.com']],
  ['NetEase', ['163.com', 'netease.com', 'qiye.163.com']],
  ['Alibaba Mail', ['mxhichina.com', 'aliyun.com']],
  ['Naver', ['naver.com']],
  ['Orange', ['orange.fr']],
  ['Free.fr', ['proxad.net']],
  ['Seznam', ['seznam.cz']],
  ['Trend Micro', ['trendmicro.com', 'trendmicro.eu']],
  ['Sophos', ['hydra.sophos.com']],
  ['Hornetsecurity', ['hornetsecurity.com']],
  ['SpamExperts', ['spamexperts.com', 'antispamcloud.com']],
  ['MailChannels', ['mailchannels.net']],
  ['Hey', ['hey.com']],
  ['Rediffmail', ['rediffmailpro.com', 'rediffmail.com']],
];

const matches = (host: string, suffix: string) => host === suffix || host.endsWith('.' + suffix);

export function detectProvider(domain: string, mxHosts: string[]): string {
  if (!mxHosts.length) return NO_PROVIDER;
  for (const [re, name] of CONSUMER) {
    if (re.test(domain)) {
      // Guard against unrelated domains such as live.example.org.
      const rest = domain.split('.').slice(1);
      if (rest.length === 1 || (rest.length === 2 && /^(co|com)$/.test(rest[0]))) return name;
    }
  }
  for (const host of mxHosts) {
    for (const [name, suffixes] of MX_RULES) if (suffixes.some((s) => matches(host, s))) return name;
  }
  return OTHER_PROVIDER;
}
