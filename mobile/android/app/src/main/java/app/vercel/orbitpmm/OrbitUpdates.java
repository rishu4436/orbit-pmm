package app.vercel.orbitpmm;

import android.app.*;
import android.content.*;
import android.net.Uri;
import androidx.core.app.NotificationCompat;
import androidx.work.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import org.json.*;

public final class OrbitUpdates extends Worker {
    private static final String NAME="orbit.updates.v1", SITE="https://orbitpmm.vercel.app/";
    private final SharedPreferences prefs;
    public OrbitUpdates(Context context, WorkerParameters params) {
        super(context,params);
        prefs=context.getSharedPreferences(NAME,Context.MODE_PRIVATE);
    }
    static synchronized void configure(Context context, boolean enabled, String address, String follows,
                                       String targets, String reminders, String cursor) {
        SharedPreferences p=context.getSharedPreferences(NAME,Context.MODE_PRIVATE);
        WorkManager manager=WorkManager.getInstance(context);
        if(!enabled) {
            p.edit().clear().apply();
            manager.cancelUniqueWork(NAME);
            return;
        }
        SharedPreferences.Editor edit=p.edit();
        if(!address.equals(p.getString("address",null))) edit.clear();
        if(cursor.matches("[0-9]{1,16}")) {
            long current=address.equals(p.getString("address",null))?p.getLong("cursor",0):0;
            edit.putLong("cursor",Math.max(current,Long.parseLong(cursor)));
        }
        edit.putString("address",address).putString("follows",follows).putString("targets",targets)
            .putString("reminders",reminders).apply();
        PeriodicWorkRequest job=new PeriodicWorkRequest.Builder(OrbitUpdates.class,15,TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build();
        manager.enqueueUniquePeriodicWork(NAME,ExistingPeriodicWorkPolicy.KEEP,job);
    }
    @Override public Result doWork() {
        String me=prefs.getString("address",null);
        if(me==null) return Result.success();
        try {
            long now=System.currentTimeMillis()/1000;
            JSONArray reminders=new JSONArray(prefs.getString("reminders","[]"));
            for(int i=0;i<reminders.length();i++) {
                JSONObject m=reminders.getJSONObject(i);
                long close=m.getLong("end");
                String id=m.getString("id");
                if(now>=close-3600 && now<close && id.matches("[1-4]/[0-9]+") && !prefs.contains("sent-"+id)){
                    notifyUser(me,"Closing soon",m.getString("title"),"#market/"+id);
                    prefs.edit().putBoolean("sent-"+id,true).apply();
                }
            }
            if(me.isEmpty() || (me.equals("guest") && prefs.getString("follows","").isEmpty())) return Result.success();
            String follows=","+prefs.getString("follows","")+",";
            String targets=","+prefs.getString("targets","")+",";
            for(int page=0;page<4 && !isStopped();page++){
                long cursor=prefs.getLong("cursor",0);
                HttpURLConnection c=(HttpURLConnection)new URL(SITE+"api/social?after="+cursor).openConnection();
                c.setConnectTimeout(10000); c.setReadTimeout(15000); c.setInstanceFollowRedirects(false);
                StringBuilder data=new StringBuilder();
                try(BufferedReader in=new BufferedReader(new InputStreamReader(c.getInputStream(),StandardCharsets.UTF_8))) {
                    String line;
                    while((line=in.readLine())!=null) data.append(line);
                }finally{ c.disconnect(); }
                JSONObject response=new JSONObject(data.toString());
                JSONArray events=response.getJSONArray("events");
                for(int i=0;i<events.length();i++){
                    JSONObject event=events.getJSONObject(i),action=event.getJSONObject("action");
                    String author=event.getString("author"),target=action.optString("target","");
                    if(me.equals(author)||!action.optBoolean("active",true))continue;
                    String type=action.getString("type");
                    if(type.equals("follow")&&me.equals(target))
                        notifyUser(me,"New follower","A trader followed your profile.","#traders/"+author);
                    if(type.equals("post")&&follows.contains(","+author+","))
                        notifyUser(me,"New prediction","A trader you follow posted a prediction.","#feed/post/"+event.getString("id"));
                    if(!target.isEmpty()&&targets.contains(","+target+",")&&
                        (type.equals("like")||type.equals("reply")||type.equals("repost")))
                        notifyUser(me,"Trader activity","New "+type+" on your prediction.","#feed/post/"+target);
                }
                synchronized(OrbitUpdates.class){
                    if(!me.equals(prefs.getString("address",null)))return Result.success();
                    prefs.edit().putLong("cursor",Math.max(prefs.getLong("cursor",0),response.getLong("cursor"))).apply();
                }
                if(!response.getBoolean("more"))break;
            }
            return Result.success();
        } catch(Exception e){return Result.retry();}
    }
    private void notifyUser(String address,String title,String text,String route) {
        if(!address.equals(prefs.getString("address",null))) return;
        Context ctx=getApplicationContext();
        NotificationManager manager=ctx.getSystemService(NotificationManager.class);
        if(!manager.areNotificationsEnabled())return;
        manager.createNotificationChannel(new NotificationChannel(NAME,"Orbit activity",NotificationManager.IMPORTANCE_DEFAULT));
        Intent open=new Intent(ctx,MainActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse(SITE+route));
        PendingIntent tap=PendingIntent.getActivity(ctx,route.hashCode(),open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        manager.notify(route.hashCode(),new NotificationCompat.Builder(ctx,NAME)
            .setSmallIcon(R.drawable.planet).setContentTitle(title).setContentText(text)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(tap).build());
    }
}
