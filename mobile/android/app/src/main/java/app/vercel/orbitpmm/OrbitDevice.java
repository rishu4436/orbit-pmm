package app.vercel.orbitpmm;

import android.content.*;
import android.security.keystore.*;
import android.util.Base64;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.security.*;
import java.util.Arrays;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import net.i2p.crypto.eddsa.*;
import net.i2p.crypto.eddsa.spec.*;

@CapacitorPlugin(name="OrbitDevice")
public class OrbitDevice extends Plugin {
    private static final String ALIAS = "orbit.testnet.wallet.v1";
    private static final int STRONG = BiometricManager.Authenticators.BIOMETRIC_STRONG;
    private static final EdDSAParameterSpec CURVE = EdDSANamedCurveTable.getByName("Ed25519");
    private boolean prompting;
    private static String encode(byte[] bytes) { return Base64.encodeToString(bytes,Base64.NO_WRAP); }
    private static byte[] decode(String value) { return Base64.decode(value,Base64.DEFAULT); }

    @PluginMethod public void ready(PluginCall call) {
        getActivity().runOnUiThread(() -> ((MainActivity)getActivity()).ready());
        call.resolve();
    }

    @PluginMethod public void wallet(PluginCall call) {
        getActivity().runOnUiThread(() -> start(call));
    }

    private void start(PluginCall call) {
        if (prompting) { call.reject("Finish the current biometric check first."); return; }
        if (BiometricManager.from(getContext()).canAuthenticate(STRONG) != BiometricManager.BIOMETRIC_SUCCESS) {
            call.reject("Set up a strong biometric in Android settings or use a temporary wallet.");
            return;
        }
        SharedPreferences store = getContext().getSharedPreferences(ALIAS,Context.MODE_PRIVATE);
        String operation = call.getString("operation","");
        boolean unlocking = operation.equals("unlock");
        boolean fresh = !store.contains("sealed");
        if (!unlocking && (fresh || !(operation.equals("transaction") || operation.equals("social")))) {
            call.reject("Unlock your device wallet first."); return;
        }
        try {
            byte[] digest = unlocking ? null : decode(call.getString("digest",""));
            if (digest != null && digest.length != 32) { call.reject("Invalid signing request."); return; }
            KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
            keys.load(null);
            SecretKey key;
            if (fresh) {
                KeyGenerator generator = KeyGenerator.getInstance("AES","AndroidKeyStore");
                generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256).setUserAuthenticationRequired(true)
                    .setInvalidatedByBiometricEnrollment(true).build());
                key = generator.generateKey();
            } else key = (SecretKey)keys.getKey(ALIAS,null);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            if (fresh) cipher.init(Cipher.ENCRYPT_MODE,key);
            else cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,decode(store.getString("iv",""))));
            String title = unlocking ? (fresh ? "Create device wallet" : "Unlock device wallet")
                : operation.equals("transaction") ? "Sign Testnet transaction" : "Sign public social action";
            BiometricPrompt prompt = new BiometricPrompt(getActivity(),ContextCompat.getMainExecutor(getContext()),
                new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationError(int code, CharSequence reason) {
                    prompting=false;
                    call.reject(reason.toString());
                }
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    prompting=false;
                    byte[] seed=null;
                    try {
                        Cipher approved=result.getCryptoObject().getCipher();
                        if (fresh) {
                            seed=new byte[32];
                            new SecureRandom().nextBytes(seed);
                            byte[] sealed=approved.doFinal(seed);
                            if (!store.edit().putString("sealed",encode(sealed))
                                .putString("iv",encode(approved.getIV())).commit()) throw new IOException();
                        } else seed=approved.doFinal(decode(store.getString("sealed","")));
                        EdDSAPrivateKeySpec spec=new EdDSAPrivateKeySpec(seed,CURVE);
                        EdDSAPrivateKey signingKey=new EdDSAPrivateKey(spec);
                        JSObject response=new JSObject();
                        response.put("publicKey",encode(signingKey.getAbyte()));
                        if (digest!=null) {
                            if (!MessageDigest.isEqual(signingKey.getAbyte(),decode(call.getString("expected",""))))
                                throw new GeneralSecurityException();
                            EdDSAEngine engine=new EdDSAEngine(MessageDigest.getInstance("SHA-512"));
                            engine.initSign(signingKey);
                            engine.update(digest);
                            response.put("signature",encode(engine.sign()));
                        }
                        call.resolve(response);
                    } catch (Exception e) { call.reject("Could not unlock this Testnet wallet."); }
                    finally { if(seed!=null) Arrays.fill(seed,(byte)0); }
                }
            });
            prompting=true;
            prompt.authenticate(new BiometricPrompt.PromptInfo.Builder().setTitle(title)
                .setSubtitle("Orbit PMM · Stellar Testnet").setAllowedAuthenticators(STRONG)
                .setNegativeButtonText("Cancel").build(),new BiometricPrompt.CryptoObject(cipher));
        } catch (Exception e) {
            prompting=false;
            call.reject("Device wallet unavailable. Your biometric enrollment may have changed.");
        }
    }

    @PluginMethod public void shareCard(PluginCall call) {
        try {
            byte[] data=decode(call.getString("png",""));
            if (data.length<8 || data.length>4000000) throw new IOException();
            File dir=new File(getContext().getCacheDir(),"cards");
            dir.mkdirs();
            File file=new File(dir,"orbit-prediction.png");
            try(FileOutputStream out=new FileOutputStream(file)){out.write(data);}
            Intent send = new Intent(Intent.ACTION_SEND).setType("image/png")
                .putExtra(Intent.EXTRA_STREAM,FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".fileprovider",file))
                .putExtra(Intent.EXTRA_TEXT,call.getString("text"))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(send,"Share prediction"));
            call.resolve();
        } catch(Exception ex){call.reject("Could not share the prediction card.");}
    }
    @PluginMethod public void watch(PluginCall call) {
        OrbitUpdates.configure(getContext(),call.getBoolean("enabled",false),call.getString("address",""),
            call.getString("follows",""),call.getString("targets",""),call.getString("reminders","[]"),
            call.getString("cursor","0"));
        call.resolve();
    }
}
