import { useState, useEffect } from "preact/hooks";
import { ExternalLink } from "lucide-preact";
import { Button } from "../../components/Button";
import { getSystemInfo, updatePoolInfo, restartSystem } from "../../utils/api";
import { logger } from "../../utils/logger";
import { useToast } from "../../context/ToastContext";
import { Container } from "../../components/Container";
import { PageHeading } from "../../components/PageHeading";
import {
  DEFAULT_POOL,
  OTHER_POOL,
  PLAIN_CONNECTION,
  POOL_PRESETS,
  PoolConnection,
  addressError,
  connectionError,
  connectionFromInfo,
  connectionPayload,
  dashboardLink,
  findPreset,
  optionForSavedUrl,
  savedPoolLink,
} from "./pools";

export function PoolsPage() {
  const { showToast } = useToast();
  const [formData, setFormData] = useState({
    primaryPool: {
      url: "",
      port: "",
      password: "",
      user: "", // BTC payout address for predefined pools
      accountName: "", // Account name for custom pools
      workerName: "", // Worker name for custom pools
    },
    fallbackPool: {
      url: "",
      port: "",
      password: "",
      user: "", // BTC payout address for predefined pools
      accountName: "", // Account name for custom pools
      workerName: "", // Worker name for custom pools
    },
    stratumOption: DEFAULT_POOL.url, // Selected pool option: preset URL or "Other"
    fallbackOption: "", // Selected fallback pool option: predefined pool URLs, "Other", or empty
  });
  const [loading, setLoading] = useState(false);
  // Protocol and encryption for custom ("Other") pools.
  const [primaryConn, setPrimaryConn] = useState<PoolConnection>(PLAIN_CONNECTION);
  const [fallbackConn, setFallbackConn] = useState<PoolConnection>(PLAIN_CONNECTION);
  // The pool and address the miner uses now (not the form), for the "Mining on" card.
  const [saved, setSaved] = useState<{ url: string; port?: number; user: string } | null>(null);

  useEffect(() => {
    // Load current settings
    const loadSettings = async () => {
      try {
        const systemInfo = await getSystemInfo();
        setSaved({
          url: systemInfo.stratumURL || "",
          port: systemInfo.stratumPort,
          user: systemInfo.stratumUser || "",
        });
        // With no pool saved, select the default preset (the ACS solo pool).
        const matchedOption = optionForSavedUrl(systemInfo.stratumURL);
        const savedURL =
          matchedOption === OTHER_POOL ? systemInfo.stratumURL || "" : matchedOption;

                // Parse existing saved data to properly populate form on load
        const parseExistingUserData = (userField: string, isCustomPool: boolean) => {
          if (isCustomPool && userField && userField.includes('.')) {
            const [accountName, ...workerParts] = userField.split('.');
            return {
              accountName: accountName || "",
              workerName: workerParts.join('.') || "ACSBitaxeTouch",
              user: "",
            };
          }
          return {
            accountName: "",
            workerName: isCustomPool ? "ACSBitaxeTouch" : "",
            user: userField || "",
          };
        };

        const getPrimaryPoolData = () => {
          const primaryUserData = parseExistingUserData(systemInfo.stratumUser || "", matchedOption === "Other");

          if (matchedOption === "Other") {
            // Custom pools - load existing data or defaults
            return {
              url: savedURL,
              port: systemInfo.stratumPort?.toString() || "",
              password: systemInfo.stratumPassword || "",
              user: primaryUserData.user,
              accountName: primaryUserData.accountName,
              workerName: primaryUserData.workerName,
            };
          } else {
            // Predefined pools use existing data
            return {
              url: savedURL,
              port: systemInfo.stratumPort?.toString() || "",
              password: systemInfo.stratumPassword || "",
              user: primaryUserData.user,
              accountName: primaryUserData.accountName,
              workerName: primaryUserData.workerName,
            };
          }
        };

                const getFallbackPoolData = () => {
          const fallbackMatchedOption = systemInfo.fallbackStratumURL
            ? findPreset(systemInfo.fallbackStratumURL)?.url ?? OTHER_POOL
            : "";

          const fallbackUserData = parseExistingUserData(systemInfo.fallbackStratumUser || "", fallbackMatchedOption === "Other");

          if (fallbackMatchedOption === "Other") {
            // Custom fallback pools - load existing data or defaults
            return {
              url: systemInfo.fallbackStratumURL || "",
              port: systemInfo.fallbackStratumPort?.toString() || "",
              password: systemInfo.fallbackStratumPassword || "",
              user: fallbackUserData.user,
              accountName: fallbackUserData.accountName,
              workerName: fallbackUserData.workerName,
              option: fallbackMatchedOption,
            };
          } else {
            // Predefined fallback pools use existing data
            return {
              url: systemInfo.fallbackStratumURL || "",
              port: systemInfo.fallbackStratumPort?.toString() || "",
              password: systemInfo.fallbackStratumPassword || "",
              user: fallbackUserData.user,
              accountName: fallbackUserData.accountName,
              workerName: fallbackUserData.workerName,
              option: fallbackMatchedOption,
            };
          }
        };

        setPrimaryConn(
          connectionFromInfo(
            systemInfo.stratumProtocol,
            systemInfo.stratumTLS,
            systemInfo.stratumV2AuthorityPubkey
          )
        );
        setFallbackConn(
          connectionFromInfo(
            systemInfo.fallbackStratumProtocol,
            systemInfo.fallbackStratumTLS,
            systemInfo.fallbackStratumV2AuthorityPubkey
          )
        );

        const primaryPoolData = getPrimaryPoolData();
        const fallbackPoolData = getFallbackPoolData();

        setFormData({
          primaryPool: {
            url: primaryPoolData.url,
            port: primaryPoolData.port,
            password: primaryPoolData.password,
            user: primaryPoolData.user,
            accountName: primaryPoolData.accountName,
            workerName: primaryPoolData.workerName,
          },
          fallbackPool: {
            url: fallbackPoolData.url,
            port: fallbackPoolData.port,
            password: fallbackPoolData.password,
            user: fallbackPoolData.user,
            accountName: fallbackPoolData.accountName,
            workerName: fallbackPoolData.workerName,
          },
          stratumOption: matchedOption,
          fallbackOption: fallbackPoolData.option,
        });
      } catch (error) {
        logger.error("Failed to load settings:", error);
        showToast("Failed to load current settings", "error");
      }
    };

    loadSettings();
  }, [showToast]);

  const handleInputChange = (poolType, field) => (e: Event) => {
    const target = e.target as HTMLInputElement;
    setFormData((prev) => ({
      ...prev,
      [poolType]: {
        ...prev[poolType],
        [field]: target.value,
      },
    }));
  };

  const handleStratumOptionChange = (e: Event) => {
    const target = e.target as HTMLSelectElement;
    const option = target.value;

    setFormData((prev) => ({
      ...prev,
      stratumOption: option,
      primaryPool: {
        ...prev.primaryPool,
        url: option !== "Other" ? option : "",
        // Clear custom pool fields when switching to "Other"
        accountName: option === "Other" ? "" : prev.primaryPool.accountName,
        workerName: option === "Other" ? "ACSBitaxeTouch" : prev.primaryPool.workerName,
        port: option === "Other" ? "" : prev.primaryPool.port,
        password: option === "Other" ? "" : prev.primaryPool.password,
      },
    }));
  };

  const handleFallbackOptionChange = (e: Event) => {
    const target = e.target as HTMLSelectElement;
    const option = target.value;

    setFormData((prev) => ({
      ...prev,
      fallbackOption: option,
      fallbackPool: {
        ...prev.fallbackPool,
        url: option !== "Other" ? option : "",
        // Clear custom pool fields when switching to "Other"
        accountName: option === "Other" ? "" : prev.fallbackPool.accountName,
        workerName: option === "Other" ? "ACSBitaxeTouch" : prev.fallbackPool.workerName,
        port: option === "Other" ? "" : prev.fallbackPool.port,
        password: option === "Other" ? "" : prev.fallbackPool.password,
      },
    }));
  };

  const handleSubmitAndRestart = async (e: Event) => {
    e.preventDefault();
    setLoading(true);

    try {
      // Validate primary pool settings
      if (formData.stratumOption === "Other") {
        // For custom pools, URL, port, account name and worker name are required
        if (!formData.primaryPool.url.trim()) {
          throw new Error("Stratum URL is required for custom pools");
        }
        if (!formData.primaryPool.port.trim()) {
          throw new Error("Port is required for custom pools");
        }
        const primaryPort = parseInt(formData.primaryPool.port, 10);
        if (isNaN(primaryPort)) {
          throw new Error("Primary port must be a valid number");
        }
        if (!formData.primaryPool.accountName.trim()) {
          throw new Error("Account name is required for custom pools");
        }
        if (!formData.primaryPool.workerName.trim()) {
          throw new Error("Worker name is required for custom pools");
        }
        const connErr = connectionError(primaryConn);
        if (connErr) {
          throw new Error(connErr);
        }
      } else {
        // For preset pools, the payout address must suit the pool's network
        const preset = findPreset(formData.stratumOption);
        const err = preset ? addressError(preset, formData.primaryPool.user) : null;
        if (err) {
          throw new Error(err);
        }
      }

      // Validate fallback pool settings
      let fallbackPort = null;
      if (formData.fallbackOption === "Other") {
        // URL, port, account name and worker name are required for custom fallback pools
        if (!formData.fallbackPool.url.trim()) {
          throw new Error("Fallback stratum URL is required for custom pools");
        }
        if (!formData.fallbackPool.port.trim()) {
          throw new Error("Fallback port is required for custom pools");
        }
        fallbackPort = parseInt(formData.fallbackPool.port, 10);
        if (isNaN(fallbackPort)) {
          throw new Error("Fallback port must be a valid number");
        }
        if (!formData.fallbackPool.accountName.trim()) {
          throw new Error("Fallback account name is required for custom pools");
        }
        if (!formData.fallbackPool.workerName.trim()) {
          throw new Error("Fallback worker name is required for custom pools");
        }
        const connErr = connectionError(fallbackConn);
        if (connErr) {
          throw new Error(`Fallback: ${connErr}`);
        }
      } else if (formData.fallbackOption && formData.fallbackOption !== "Other") {
        // For preset fallback pools, the payout address must suit the pool's network
        const preset = findPreset(formData.fallbackOption);
        const err = preset ? addressError(preset, formData.fallbackPool.user) : null;
        if (err) {
          throw new Error(`Fallback: ${err}`);
        }
      }

      // Use either the selected option or the custom URL
      const primaryURL =
        formData.stratumOption !== "Other" ? formData.stratumOption : formData.primaryPool.url;

      const fallbackURL =
        formData.fallbackOption && formData.fallbackOption !== "Other"
          ? formData.fallbackOption
          : formData.fallbackPool.url;

      // Prepare stratum user fields
      const primaryStratumUser = formData.stratumOption === "Other"
        ? `${formData.primaryPool.accountName}.${formData.primaryPool.workerName}`
        : formData.primaryPool.user;

      const fallbackStratumUser = formData.fallbackOption === "Other"
        ? `${formData.fallbackPool.accountName}.${formData.fallbackPool.workerName}`
        : formData.fallbackPool.user;

      // First save the settings
      await updatePoolInfo(
        primaryURL,
        formData.stratumOption === "Other"
          ? parseInt(formData.primaryPool.port, 10)
          : findPreset(primaryURL)?.port ?? 3333, // Preset pools carry their own port
        formData.primaryPool.password,
        primaryStratumUser, // BTC address for predefined pools, accountName.workerName for custom pools
        fallbackURL || undefined,
        formData.fallbackOption === "Other" && fallbackPort
          ? fallbackPort
          : findPreset(fallbackURL)?.port ?? null,
        formData.fallbackPool.password || undefined,
        fallbackStratumUser || undefined, // BTC address for predefined pools, accountName.workerName for custom pools
        {
          // Preset pools use plain Stratum V1; custom pools use the chosen connection.
          ...connectionPayload(
            "stratum",
            formData.stratumOption === OTHER_POOL ? primaryConn : PLAIN_CONNECTION
          ),
          ...(fallbackURL
            ? connectionPayload(
                "fallbackStratum",
                formData.fallbackOption === OTHER_POOL ? fallbackConn : PLAIN_CONNECTION
              )
            : {}),
        }
      );
      showToast("Pool settings updated successfully", "success");

      // Then restart the system
      await restartSystem();
      showToast("System is restarting...", "info");
    } catch (error) {
      logger.error("Failed to update settings or restart:", error);
      showToast(
        error instanceof Error ? error.message : "Failed to update settings or restart",
        "error"
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Container>
      <PageHeading
        title='Pool Settings'
        subtitle='Configure mining pools and stratum connections.'
        link='https://help.advancedcryptoservices.com/en/articles/11517348-mining-pools'
      />

      {saved && <MiningOn saved={saved} />}

      <div className='bg-[var(--card-bg)] rounded-lg shadow-md max-w-full md:max-w-3xl'>
        <form onSubmit={handleSubmitAndRestart}>
          <div className='flex justify-between items-center mb-4'>
            <h2 className='text-xl font-medium'>Stratum URLs</h2>
          </div>

          <div className='mb-8'>
            <div className='grid grid-cols-1 gap-4 mb-4 border border-slate-700 rounded-md p-4'>
              <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                <div>
                  <label
                    className='block text-sm font-medium mb-1 text-left'
                    htmlFor='stratumOption'
                  >
                    Stratum URL
                  </label>
                  <select
                    id='stratumOption'
                    name='stratumOption'
                    value={formData.stratumOption}
                    onChange={handleStratumOptionChange}
                    className='w-full p-2 pr-8 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                    required
                  >
                    {POOL_PRESETS.map((preset) => (
                      <option key={preset.url} value={preset.url}>
                        {preset.label}
                      </option>
                    ))}
                    <option value={OTHER_POOL}>{OTHER_POOL}</option>
                  </select>
                  {formData.stratumOption === "Other" && (
                    <div className='mt-2'>
                      <input
                        type='text'
                        name='primaryUrl'
                        value={formData.primaryPool.url}
                        onChange={handleInputChange("primaryPool", "url")}
                        className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                        placeholder='btc.global.luxor.tech'
                        required
                      />
                      <p className='text-sm text-gray-400 mt-1'>
                        Do not include "stratum+tcp://" prefix or port number. Enter only the
                        hostname.
                      </p>
                    </div>
                  )}
                </div>
                <div>
                  {formData.stratumOption === "Other" ? (
                    <>
                      <label
                        className='block text-sm font-medium mb-1 text-left'
                        htmlFor='primaryPort'
                      >
                        Stratum Port
                      </label>
                      <input
                        type='text'
                        id='primaryPort'
                        name='primaryPort'
                        value={formData.primaryPool.port}
                        onChange={handleInputChange("primaryPool", "port")}
                        className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                        placeholder='e.g., 3333'
                        required
                      />
                    </>
                  ) : (
                    <>
                      <label
                        className='block text-sm font-medium mb-1 text-left'
                        htmlFor='primaryBtcAddress'
                      >
                        BTC Payout Address
                      </label>
                      <input
                        type='text'
                        id='primaryBtcAddress'
                        name='primaryBtcAddress'
                        value={formData.primaryPool.user}
                        onChange={handleInputChange("primaryPool", "user")}
                        className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                        placeholder={
                          findPreset(formData.stratumOption)?.network === "testnet4"
                            ? "tb1... (testnet address)"
                            : "Enter your BTC payout address"
                        }
                        required
                      />
                    </>
                  )}
                </div>
              </div>

              <PoolNote option={formData.stratumOption} user={formData.primaryPool.user} />

              {formData.stratumOption === "Other" && (
                <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                  <div>
                    <label
                      className='block text-sm font-medium mb-1 text-left'
                      htmlFor='primaryAccountName'
                    >
                      Account Name
                    </label>
                    <input
                      type='text'
                      id='primaryAccountName'
                      name='primaryAccountName'
                      value={formData.primaryPool.accountName}
                      onChange={handleInputChange("primaryPool", "accountName")}
                      className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                      placeholder='Enter account name'
                      required
                    />
                  </div>
                  <div>
                    <label
                      className='block text-sm font-medium mb-1 text-left'
                      htmlFor='primaryWorkerName'
                    >
                      Worker Name
                    </label>
                    <input
                      type='text'
                      id='primaryWorkerName'
                      name='primaryWorkerName'
                      value={formData.primaryPool.workerName}
                      onChange={handleInputChange("primaryPool", "workerName")}
                      className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                      placeholder='Enter worker name'
                      required
                    />
                  </div>
                </div>
              )}

              {formData.stratumOption === OTHER_POOL && (
                <ConnectionFields id='primary' value={primaryConn} onChange={setPrimaryConn} />
              )}

              <div>
                <label
                  className='block text-sm font-medium mb-1 text-left'
                  htmlFor='primaryPassword'
                >
                  Password
                </label>
                <input
                  type='text'
                  id='primaryPassword'
                  name='primaryPassword'
                  value={formData.primaryPool.password}
                  onChange={handleInputChange("primaryPool", "password")}
                  className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                  placeholder='Enter password (optional)'
                />
              </div>
            </div>
          </div>

          {/* Fallback Stratum URL Section */}
          <div className='mb-8'>
            <h2 className='text-xl font-medium mb-4'>Fallback Stratum URL</h2>
            <div className='grid grid-cols-1 gap-4 mb-4 border border-slate-700 rounded-md p-4'>
              <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                <div>
                  <label
                    className='block text-sm font-medium mb-1 text-left'
                    htmlFor='fallbackOption'
                  >
                    Fallback URL
                  </label>
                  <select
                    id='fallbackOption'
                    name='fallbackOption'
                    value={formData.fallbackOption}
                    onChange={handleFallbackOptionChange}
                    className='w-full p-2 pr-8 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                  >
                    <option value=''>Select a fallback pool</option>
                    {POOL_PRESETS.map((preset) => (
                      <option key={preset.url} value={preset.url}>
                        {preset.label}
                      </option>
                    ))}
                    <option value={OTHER_POOL}>{OTHER_POOL}</option>
                  </select>
                  {formData.fallbackOption === "Other" && (
                    <div className='mt-2'>
                      <input
                        type='text'
                        name='fallbackUrl'
                        value={formData.fallbackPool.url}
                        onChange={handleInputChange("fallbackPool", "url")}
                        className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                        placeholder='btc.global.luxor.tech'
                        required
                      />
                      <p className='text-sm text-gray-400 mt-1'>
                        Do not include "stratum+tcp://" prefix or port number. Enter only the
                        hostname.
                      </p>
                    </div>
                  )}
                </div>
                <div>
                  {formData.fallbackOption &&
                    (formData.fallbackOption === "Other" ? (
                      <>
                        <label
                          className='block text-sm font-medium mb-1 text-left'
                          htmlFor='fallbackPort'
                        >
                          Fallback Port
                        </label>
                        <input
                          type='text'
                          id='fallbackPort'
                          name='fallbackPort'
                          value={formData.fallbackPool.port}
                          onChange={handleInputChange("fallbackPool", "port")}
                          className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                          placeholder='e.g., 3333'
                          required
                        />
                      </>
                    ) : (
                      <>
                        <label
                          className='block text-sm font-medium mb-1 text-left'
                          htmlFor='fallbackBtcAddress'
                        >
                          Fallback BTC Payout Address
                        </label>
                        <input
                          type='text'
                          id='fallbackBtcAddress'
                          name='fallbackBtcAddress'
                          value={formData.fallbackPool.user}
                          onChange={handleInputChange("fallbackPool", "user")}
                          className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                          placeholder='Enter your BTC payout address'
                          required={!!formData.fallbackOption}
                        />
                      </>
                    ))}
                </div>
              </div>

              {formData.fallbackOption === "Other" && (
                <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                  <div>
                    <label
                      className='block text-sm font-medium mb-1 text-left'
                      htmlFor='fallbackAccountName'
                    >
                      Account Name
                    </label>
                    <input
                      type='text'
                      id='fallbackAccountName'
                      name='fallbackAccountName'
                      value={formData.fallbackPool.accountName}
                      onChange={handleInputChange("fallbackPool", "accountName")}
                      className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                      placeholder='Enter account name'
                      required
                    />
                  </div>
                  <div>
                    <label
                      className='block text-sm font-medium mb-1 text-left'
                      htmlFor='fallbackWorkerName'
                    >
                      Worker Name
                    </label>
                    <input
                      type='text'
                      id='fallbackWorkerName'
                      name='fallbackWorkerName'
                      value={formData.fallbackPool.workerName}
                      onChange={handleInputChange("fallbackPool", "workerName")}
                      className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                      placeholder='Enter worker name'
                      required
                    />
                  </div>
                </div>
              )}

              {formData.fallbackOption === OTHER_POOL && (
                <ConnectionFields id='fallback' value={fallbackConn} onChange={setFallbackConn} />
              )}

              <div>
                <label
                  className='block text-sm font-medium mb-1 text-left'
                  htmlFor='fallbackPassword'
                >
                  Fallback Password
                </label>
                <input
                  type='text'
                  id='fallbackPassword'
                  name='fallbackPassword'
                  value={formData.fallbackPool.password}
                  onChange={handleInputChange("fallbackPool", "password")}
                  className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)]'
                  placeholder='Enter password (optional)'
                />
              </div>
            </div>
          </div>

          <p className='text-sm text-acs-ink-muted mb-4'>
            Want steady payouts instead of solo mining? Choose Other and enter a pool that pays
            shares, such as Luxor (btc.global.luxor.tech).
          </p>

          <Button type='submit' disabled={loading} className='bg-blue-600 hover:bg-blue-700'>
            {loading ? "Processing..." : "Save & Restart Device"}
          </Button>
        </form>
      </div>
    </Container>
  );
}

/** Protocol and encryption for a custom pool. */
function ConnectionFields({
  id,
  value,
  onChange,
}: {
  id: string;
  value: PoolConnection;
  onChange: (c: PoolConnection) => void;
}) {
  const err = connectionError(value);
  return (
    <div className='grid grid-cols-1 md:grid-cols-2 gap-4 text-left'>
      <div>
        <label className='block text-sm font-medium mb-1' htmlFor={`${id}Protocol`}>
          Protocol
        </label>
        <select
          id={`${id}Protocol`}
          value={value.protocol}
          onChange={(e) =>
            onChange({
              ...value,
              protocol: (e.target as HTMLSelectElement).value === "SV2" ? "SV2" : "SV1",
            })
          }
          className='w-full p-2 pr-8 border border-slate-700 rounded-md bg-[var(--input-bg)]'
        >
          <option value='SV1'>Stratum V1</option>
          <option value='SV2'>Stratum V2 (always encrypted)</option>
        </select>
        <p className='text-sm text-gray-400 mt-1'>Use V2 only if the pool lists a Stratum V2 port.</p>
      </div>
      <div>
        {value.protocol === "SV1" ? (
          <label className='flex items-center gap-2 mt-7' htmlFor={`${id}Tls`}>
            <input
              type='checkbox'
              id={`${id}Tls`}
              checked={value.tls}
              onChange={(e) => onChange({ ...value, tls: (e.target as HTMLInputElement).checked })}
            />
            <span className='text-sm'>Encrypt with TLS (the pool's TLS port)</span>
          </label>
        ) : (
          <>
            <label className='block text-sm font-medium mb-1' htmlFor={`${id}Pubkey`}>
              Pool authority key (optional)
            </label>
            <input
              type='text'
              id={`${id}Pubkey`}
              value={value.pubkey}
              onChange={(e) => onChange({ ...value, pubkey: (e.target as HTMLInputElement).value })}
              className='w-full p-2 border border-slate-700 rounded-md bg-[var(--input-bg)] font-mono'
              placeholder='Key from the pool'
            />
            <p className='text-sm text-gray-400 mt-1'>
              With the key, the miner checks that it is talking to this pool.
            </p>
            {err && <p className='text-sm text-acs-danger mt-1'>{err}</p>}
          </>
        )}
      </div>
    </div>
  );
}

/** Note, network warning and dashboard link for the selected preset pool. */
function PoolNote({ option, user }: { option: string; user: string }) {
  const preset = findPreset(option);
  if (!preset || (!preset.note && !preset.dashboardUrl)) return null;
  const link = dashboardLink(preset, user);
  const err = user.trim() ? addressError(preset, user) : null;
  return (
    <div className='text-sm text-acs-ink-muted text-left'>
      {preset.note && <p>{preset.note}</p>}
      {err && <p className='text-acs-danger mt-1'>{err}</p>}
      {link && (
        <p className='mt-1'>
          <a href={link} target='_blank' rel='noopener noreferrer' className='text-acs-accent underline'>
            Open your pool dashboard
          </a>
        </p>
      )}
    </div>
  );
}

/** The saved pool and address, with a link to this address on the pool's own site. */
function MiningOn({ saved }: { saved: { url: string; port?: number; user: string } }) {
  if (!saved.url) return null;
  const preset = findPreset(saved.url);
  const link = savedPoolLink(saved.url, saved.user);
  const address = saved.user.split(".")[0];
  return (
    <div className='bg-[var(--card-bg)] border border-slate-700 rounded-lg p-4 mb-4 max-w-full md:max-w-3xl text-left'>
      <p className='text-sm text-acs-ink-muted'>Mining on</p>
      <p className='text-lg font-medium'>
        {preset ? preset.label : saved.url}
        {!preset && saved.port ? `:${saved.port}` : ""}
      </p>
      {address && <p className='text-sm text-acs-ink-muted font-mono break-all mt-1'>{address}</p>}
      {link && (
        <a
          href={link.url}
          target='_blank'
          rel='noopener noreferrer'
          className='inline-flex items-center gap-1 mt-3 text-acs-accent underline'
        >
          See your miner on {link.name}
          <ExternalLink size={16} aria-hidden='true' />
        </a>
      )}
    </div>
  );
}
