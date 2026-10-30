import java.nio.file.*;
import java.security.*;
import java.io.*;
import java.util.Base64;
public class SignRelease {
 public static void main(String[] args)throws Exception {
  char[] password=System.getenv("HEARTH_SIGNING_PASSWORD").toCharArray();
  KeyStore ks=KeyStore.getInstance(new File(args[0]),password);
  Signature signature=Signature.getInstance("SHA256withRSA");
  signature.initSign((PrivateKey)ks.getKey("hearth",password));
  byte[] payload=Files.readAllBytes(Path.of(args[1])); signature.update(payload);
  String result="{\"payload\":\""+Base64.getEncoder().encodeToString(payload)+"\",\"signature\":\""+Base64.getEncoder().encodeToString(signature.sign())+"\"}";
  Files.writeString(Path.of(args[2]),result);
  Files.write(Path.of(args[3]),ks.getCertificate("hearth").getEncoded());
 }
}
